import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { verifyOwnedActivityId, verifyOwnedCategoryId } from '#lib/server/db/ownership.js';
import {
	activeTimers,
	routineChecklistItems,
	routineGroupMemberships,
	routineGroups,
	routines,
	routineTags
} from '#lib/server/db/schema.js';
import {
	computeSkipUntilDate,
	normalizeTargetDayOfMonth,
	normalizeTargetWeekdays
} from '#lib/domain/recurrence.js';
import { toLocalDateString } from '#lib/utils/date.js';
import { getOrCreateRoutineGroup } from './routine-group.service.js';
import { resolveOrCreateTagIds } from './tag.service.js';
import type { RoutineUpsertInput } from './routine.types.js';

async function resolveGroupIdsForUser(
	userId: string,
	input: {
		groupIds?: string[] | null;
		newGroupName?: string | null;
		categoryId?: string | null;
	}
): Promise<string[]> {
	const rawIds = [...new Set((input.groupIds ?? []).filter(Boolean))];
	const verifiedIds: string[] = [];

	if (rawIds.length > 0) {
		const owned = await db
			.select({ id: routineGroups.id })
			.from(routineGroups)
			.where(and(eq(routineGroups.userId, userId), inArray(routineGroups.id, rawIds)));
		const ownedSet = new Set(owned.map((g) => g.id));
		for (const id of rawIds) {
			if (ownedSet.has(id)) verifiedIds.push(id);
		}
	}

	if (input.newGroupName && input.newGroupName.trim().length > 0) {
		const createdId = await getOrCreateRoutineGroup(userId, input.newGroupName, {
			categoryId: input.categoryId ?? null
		});
		if (!verifiedIds.includes(createdId)) {
			verifiedIds.push(createdId);
		}
	}

	return verifiedIds;
}

export async function createRoutine(
	userId: string,
	input: RoutineUpsertInput
): Promise<{ id: string }> {
	const [safeCategoryId, safeActivityId, tagIds] = await Promise.all([
		verifyOwnedCategoryId(userId, input.categoryId),
		verifyOwnedActivityId(userId, input.activityId),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);
	const resolvedGroupIds = await resolveGroupIdsForUser(userId, {
		groupIds: input.groupIds,
		newGroupName: input.newGroupName,
		categoryId: safeCategoryId
	});

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(routines)
			.values({
				userId,
				categoryId: safeCategoryId,
				activityId: safeActivityId,
				name: input.name.trim(),
				description: input.description?.trim() || null,
				focusLevel: input.focusLevel ?? 'LOW',
				timeSlot: input.timeSlot ?? 'FLEXIBLE',
				preferredTime: input.preferredTime?.trim() || null,
				estimatedMinutes: input.estimatedMinutes,
				recurrenceType: input.recurrenceType,
				frequencyDays: input.recurrenceType === 'DAYS_INTERVAL' ? (input.frequencyDays ?? 7) : null,
				targetDaysOfWeek:
					input.recurrenceType === 'WEEKLY_DAYS'
						? normalizeTargetWeekdays(input.targetDaysOfWeek)
						: null,
				targetDayOfMonth:
					input.recurrenceType === 'MONTHLY_DATE'
						? normalizeTargetDayOfMonth(input.targetDayOfMonth)
						: null
			})
			.returning({ id: routines.id });

		if (resolvedGroupIds.length > 0) {
			await tx.insert(routineGroupMemberships).values(
				resolvedGroupIds.map((gid, idx) => ({
					routineId: created.id,
					groupId: gid,
					sortOrder: idx
				}))
			);
		}

		if (tagIds.length > 0) {
			await tx
				.insert(routineTags)
				.values(tagIds.map((tagId) => ({ routineId: created.id, tagId })))
				.onConflictDoNothing();
		}

		const cleanItems = input.checklistItems.map((s) => s.trim()).filter(Boolean);
		if (cleanItems.length > 0) {
			await tx.insert(routineChecklistItems).values(
				cleanItems.map((label, idx) => ({
					routineId: created.id,
					label,
					sortOrder: idx
				}))
			);
		}

		return { id: created.id };
	});
}

export async function updateRoutine(
	userId: string,
	routineId: string,
	input: RoutineUpsertInput
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const [safeCategoryId, safeActivityId, tagIds] = await Promise.all([
		verifyOwnedCategoryId(userId, input.categoryId),
		verifyOwnedActivityId(userId, input.activityId),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);
	const resolvedGroupIds = await resolveGroupIdsForUser(userId, {
		groupIds: input.groupIds,
		newGroupName: input.newGroupName,
		categoryId: safeCategoryId
	});

	return db.transaction(async (tx) => {
		const updated = await tx
			.update(routines)
			.set({
				categoryId: safeCategoryId,
				activityId: safeActivityId,
				name: input.name.trim(),
				description: input.description?.trim() || null,
				focusLevel: input.focusLevel ?? 'LOW',
				timeSlot: input.timeSlot ?? 'FLEXIBLE',
				preferredTime: input.preferredTime?.trim() || null,
				estimatedMinutes: input.estimatedMinutes,
				recurrenceType: input.recurrenceType,
				frequencyDays: input.recurrenceType === 'DAYS_INTERVAL' ? (input.frequencyDays ?? 7) : null,
				targetDaysOfWeek:
					input.recurrenceType === 'WEEKLY_DAYS'
						? normalizeTargetWeekdays(input.targetDaysOfWeek)
						: null,
				targetDayOfMonth:
					input.recurrenceType === 'MONTHLY_DATE'
						? normalizeTargetDayOfMonth(input.targetDayOfMonth)
						: null
			})
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
			.returning({ id: routines.id });

		if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };

		await tx
			.delete(routineGroupMemberships)
			.where(eq(routineGroupMemberships.routineId, routineId));

		if (resolvedGroupIds.length > 0) {
			await tx.insert(routineGroupMemberships).values(
				resolvedGroupIds.map((gid, idx) => ({
					routineId,
					groupId: gid,
					sortOrder: idx
				}))
			);
		}

		if (input.tagNames !== undefined) {
			await tx.delete(routineTags).where(eq(routineTags.routineId, routineId));
			if (tagIds.length > 0) {
				await tx
					.insert(routineTags)
					.values(tagIds.map((tagId) => ({ routineId, tagId })))
					.onConflictDoNothing();
			}
		}

		const cleanItems = input.checklistItems.map((s) => s.trim()).filter(Boolean);
		const existingItems = await tx
			.select({
				id: routineChecklistItems.id,
				label: routineChecklistItems.label,
				sortOrder: routineChecklistItems.sortOrder
			})
			.from(routineChecklistItems)
			.where(eq(routineChecklistItems.routineId, routineId))
			.orderBy(asc(routineChecklistItems.sortOrder));

		// Preserve existing checklist item UUIDs so active_timers.checked_item_ids stays intact:
		// 1. Match exact labels first (handles reordering, insertions, deletions).
		// 2. Match same-index unmatched items second (handles in-place renames).
		const byLabel = new Map<string, Array<(typeof existingItems)[number]>>();
		for (const item of existingItems) {
			const queue = byLabel.get(item.label) ?? [];
			queue.push(item);
			byLabel.set(item.label, queue);
		}

		const matched: Array<(typeof existingItems)[number] | null> = cleanItems.map(() => null);
		const usedIds = new Set<string>();

		for (let i = 0; i < cleanItems.length; i++) {
			const queue = byLabel.get(cleanItems[i]);
			if (queue && queue.length > 0) {
				const match = queue.shift()!;
				matched[i] = match;
				usedIds.add(match.id);
			}
		}

		for (let i = 0; i < cleanItems.length; i++) {
			if (matched[i]) continue;
			const samePos = existingItems[i];
			if (samePos && !usedIds.has(samePos.id)) {
				matched[i] = samePos;
				usedIds.add(samePos.id);
			}
		}

		const idsToDelete = existingItems
			.filter((item) => !usedIds.has(item.id))
			.map((item) => item.id);
		if (idsToDelete.length > 0) {
			await tx
				.delete(routineChecklistItems)
				.where(
					and(
						eq(routineChecklistItems.routineId, routineId),
						inArray(routineChecklistItems.id, idsToDelete)
					)
				);
		}

		const toInsert: Array<{ routineId: string; label: string; sortOrder: number }> = [];
		for (let i = 0; i < cleanItems.length; i++) {
			const label = cleanItems[i];
			const existing = matched[i];
			if (existing) {
				if (existing.label !== label || existing.sortOrder !== i) {
					await tx
						.update(routineChecklistItems)
						.set({ label, sortOrder: i })
						.where(eq(routineChecklistItems.id, existing.id));
				}
			} else {
				toInsert.push({ routineId, label, sortOrder: i });
			}
		}

		if (toInsert.length > 0) {
			await tx.insert(routineChecklistItems).values(toInsert);
		}

		return { ok: true };
	});
}

export async function updateRoutineEstimate(
	userId: string,
	routineId: string,
	estimatedMinutes: number
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({ estimatedMinutes })
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function postponeRoutine(
	userId: string,
	routineId: string,
	untilDate: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			postponedUntil: untilDate,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function skipRoutineOccurrence(
	userId: string,
	routineId: string,
	timeZone: string,
	activeDateStr?: string
): Promise<{ ok: true; skippedUntil: string } | { ok: false; error: 'NOT_FOUND' }> {
	const [routine] = await db
		.select({
			id: routines.id,
			recurrenceType: routines.recurrenceType,
			frequencyDays: routines.frequencyDays,
			targetDaysOfWeek: routines.targetDaysOfWeek,
			targetDayOfMonth: routines.targetDayOfMonth
		})
		.from(routines)
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.limit(1);

	if (!routine) return { ok: false, error: 'NOT_FOUND' };

	const todayStr = activeDateStr ?? toLocalDateString(new Date(), timeZone);
	const skippedUntil = computeSkipUntilDate(routine, todayStr);

	await db
		.update(routines)
		.set({
			skippedUntil,
			postponedUntil: null,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)));

	return { ok: true, skippedUntil };
}

export async function pullRoutineToToday(
	userId: string,
	routineId: string,
	timeZone: string,
	activeDateStr?: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const todayStr = activeDateStr ?? toLocalDateString(new Date(), timeZone);
	return pullRoutineToDate(userId, routineId, todayStr);
}

export async function pullRoutineToDate(
	userId: string,
	routineId: string,
	targetDateStr: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			pulledToDate: targetDateStr,
			postponedUntil: null,
			skippedUntil: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function updateRoutinePreferredTime(
	userId: string,
	routineId: string,
	preferredTime: string | null
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({ preferredTime: preferredTime?.trim() || null })
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function clearRoutineScheduleOverride(
	userId: string,
	routineId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			postponedUntil: null,
			skippedUntil: null,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function setRoutineArchived(
	userId: string,
	routineId: string,
	archived: boolean
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	return db.transaction(async (tx) => {
		const updated = await tx
			.update(routines)
			.set({ archivedAt: archived ? new Date() : null })
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
			.returning({ id: routines.id });

		if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };

		if (archived) {
			await tx
				.delete(activeTimers)
				.where(
					and(
						eq(activeTimers.targetType, 'ROUTINE'),
						eq(activeTimers.routineId, routineId),
						eq(activeTimers.userId, userId)
					)
				);
		}

		return { ok: true };
	});
}

export async function deleteRoutine(
	userId: string,
	routineId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(routines)
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
