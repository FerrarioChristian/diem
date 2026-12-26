import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { computeElapsedSeconds } from '#lib/domain/timer.js';
import { db } from '#lib/server/db/index.js';
import {
	activeTimers,
	activities,
	categories,
	routineChecklistItems,
	routineGroupMemberships,
	routineGroups,
	routines,
	type FocusLevel,
	type RoutineTimerMode
} from '#lib/server/db/schema.js';

export interface ActiveRoutineTimerView {
	id: string;
	routineId: string;
	routineName: string;
	sessionGroup: string;
	description: string | null;
	focusLevel: FocusLevel;
	categoryName: string | null;
	categoryColor: string;
	estimatedMinutes: number;
	activityId: string | null;
	activityName: string | null;
	checklistItems: Array<{ id: string; label: string; sortOrder: number }>;
	checkedItemIds: string[];
	mode: RoutineTimerMode;
	targetSeconds: number;
	accumulatedSeconds: number;
	segmentStartedAt: string | null;
}

export type RoutineTimerCommand =
	| { action: 'start'; mode: RoutineTimerMode; targetMinutes?: number; checkedItemIds?: string[] }
	| { action: 'pause' }
	| { action: 'resume' }
	| { action: 'reset' }
	| { action: 'set_mode'; mode: RoutineTimerMode; targetMinutes?: number; resetFromNow?: boolean }
	| { action: 'extend'; extraMinutes: number }
	| { action: 'toggle_step'; stepId: string; checked: boolean }
	| { action: 'discard' };

/** Computes elapsed seconds from a persisted routine timer row at a given epoch ms. */
export function computeElapsedFromTimer(
	row: { accumulatedSeconds: number; segmentStartedAt: Date | null },
	nowMs = Date.now()
): number {
	return computeElapsedSeconds(
		row.accumulatedSeconds,
		row.segmentStartedAt ? row.segmentStartedAt.getTime() : null,
		nowMs
	);
}

export async function listActiveRoutineTimers(userId: string): Promise<ActiveRoutineTimerView[]> {
	const rows = await db
		.select({
			id: activeTimers.id,
			routineId: activeTimers.routineId,
			routineName: routines.name,
			description: routines.description,
			focusLevel: routines.focusLevel,
			estimatedMinutes: routines.estimatedMinutes,
			routineCategoryId: routines.categoryId,
			activityId: routines.activityId,
			activityName: activities.name,
			activityCategoryId: activities.categoryId,
			mode: activeTimers.mode,
			targetSeconds: activeTimers.targetSeconds,
			accumulatedSeconds: activeTimers.accumulatedSeconds,
			segmentStartedAt: activeTimers.segmentStartedAt,
			checkedItemIds: activeTimers.checkedItemIds
		})
		.from(activeTimers)
		.innerJoin(routines, eq(activeTimers.routineId, routines.id))
		.leftJoin(activities, eq(routines.activityId, activities.id))
		.where(and(eq(activeTimers.userId, userId), eq(activeTimers.targetType, 'ROUTINE')))
		.orderBy(desc(activeTimers.createdAt));

	if (rows.length === 0) return [];

	const routineIds = rows.map((r) => r.routineId).filter((id): id is string => id !== null);
	const [checklistRows, membershipRows, categoryRows] = await Promise.all([
		db
			.select()
			.from(routineChecklistItems)
			.where(inArray(routineChecklistItems.routineId, routineIds))
			.orderBy(asc(routineChecklistItems.sortOrder)),
		db
			.select({
				routineId: routineGroupMemberships.routineId,
				groupName: routineGroups.name,
				groupCategoryId: routineGroups.categoryId
			})
			.from(routineGroupMemberships)
			.innerJoin(routineGroups, eq(routineGroupMemberships.groupId, routineGroups.id))
			.where(
				and(
					eq(routineGroups.userId, userId),
					inArray(routineGroupMemberships.routineId, routineIds)
				)
			)
			.orderBy(asc(routineGroups.sortOrder)),
		db
			.select({ id: categories.id, name: categories.name, color: categories.color })
			.from(categories)
			.where(eq(categories.userId, userId))
	]);

	const catMap = new Map(categoryRows.map((c) => [c.id, c]));
	const checklistByRoutine = new Map<
		string,
		Array<{ id: string; label: string; sortOrder: number }>
	>();
	for (const item of checklistRows) {
		const list = checklistByRoutine.get(item.routineId) ?? [];
		list.push({ id: item.id, label: item.label, sortOrder: item.sortOrder });
		checklistByRoutine.set(item.routineId, list);
	}

	const groupsByRoutine = new Map<string, Array<{ name: string; categoryId: string | null }>>();
	for (const m of membershipRows) {
		const list = groupsByRoutine.get(m.routineId) ?? [];
		list.push({ name: m.groupName, categoryId: m.groupCategoryId });
		groupsByRoutine.set(m.routineId, list);
	}

	return rows
		.filter((r): r is typeof r & { routineId: string } => r.routineId !== null)
		.map((r) => {
			const groups = groupsByRoutine.get(r.routineId) ?? [];
			const resolvedCatId =
				r.routineCategoryId ??
				groups.find((g) => g.categoryId !== null)?.categoryId ??
				r.activityCategoryId ??
				null;
			const cat = resolvedCatId ? catMap.get(resolvedCatId) : null;

			return {
				id: r.id,
				routineId: r.routineId,
				routineName: r.routineName,
				sessionGroup: groups.length > 0 ? groups.map((g) => g.name).join(', ') : 'Standalone',
				description: r.description,
				focusLevel: r.focusLevel,
				categoryName: cat?.name ?? null,
				categoryColor: cat?.color ?? 'slate',
				estimatedMinutes: r.estimatedMinutes,
				activityId: r.activityId,
				activityName: r.activityName,
				checklistItems: checklistByRoutine.get(r.routineId) ?? [],
				checkedItemIds: r.checkedItemIds,
				mode: r.mode,
				targetSeconds: r.targetSeconds ?? Math.max(1, r.estimatedMinutes) * 60,
				accumulatedSeconds: r.accumulatedSeconds,
				segmentStartedAt: r.segmentStartedAt ? r.segmentStartedAt.toISOString() : null
			};
		});
}

export type RoutineStartState = 'started' | 'resumed' | 'already_running';

/** Creates, updates, pauses, resumes, extends, or discards a DB-backed routine timer. */
export async function mutateRoutineTimer(
	userId: string,
	routineId: string,
	cmd: RoutineTimerCommand
): Promise<
	{ ok: true; startState?: RoutineStartState } | { ok: false; error: 'NOT_FOUND' | 'NOT_ACTIVE' }
> {
	return db.transaction(async (tx) => {
		const [routine] = await tx
			.select({ id: routines.id, estimatedMinutes: routines.estimatedMinutes })
			.from(routines)
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
			.limit(1);

		if (!routine) return { ok: false, error: 'NOT_FOUND' };

		if (cmd.action === 'discard') {
			await tx
				.delete(activeTimers)
				.where(
					and(
						eq(activeTimers.targetType, 'ROUTINE'),
						eq(activeTimers.routineId, routineId),
						eq(activeTimers.userId, userId)
					)
				);
			return { ok: true };
		}

		const [existing] = await tx
			.select()
			.from(activeTimers)
			.where(
				and(
					eq(activeTimers.targetType, 'ROUTINE'),
					eq(activeTimers.routineId, routineId),
					eq(activeTimers.userId, userId)
				)
			)
			.for('update')
			.limit(1);

		const now = new Date();
		const nowMs = now.getTime();
		const defaultTarget = Math.max(1, routine.estimatedMinutes) * 60;

		if (cmd.action === 'start') {
			const customTarget =
				cmd.targetMinutes && cmd.targetMinutes > 0
					? Math.round(cmd.targetMinutes) * 60
					: defaultTarget;
			if (!existing) {
				await tx.insert(activeTimers).values({
					userId,
					targetType: 'ROUTINE',
					routineId,
					mode: cmd.mode,
					targetSeconds: customTarget,
					accumulatedSeconds: 0,
					segmentStartedAt: now,
					checkedItemIds: cmd.checkedItemIds ?? [],
					updatedAt: now
				});
				return { ok: true, startState: 'started' };
			}
			if (!existing.segmentStartedAt) {
				const target =
					cmd.targetMinutes && cmd.targetMinutes > 0
						? customTarget
						: (existing.targetSeconds ?? defaultTarget);
				const elapsed = computeElapsedFromTimer(existing, nowMs);
				const restartCountdown = existing.mode === 'countdown' && elapsed >= target;
				await tx
					.update(activeTimers)
					.set({
						mode: cmd.mode,
						targetSeconds: target,
						accumulatedSeconds: restartCountdown ? 0 : elapsed,
						segmentStartedAt: now,
						updatedAt: now
					})
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true, startState: 'resumed' };
			}
			return { ok: true, startState: 'already_running' };
		}

		if (!existing) return { ok: false, error: 'NOT_ACTIVE' };
		const currentElapsed = computeElapsedFromTimer(existing, nowMs);
		const currentTarget = existing.targetSeconds ?? defaultTarget;

		switch (cmd.action) {
			case 'pause':
				await tx
					.update(activeTimers)
					.set({ accumulatedSeconds: currentElapsed, segmentStartedAt: null, updatedAt: now })
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };

			case 'resume': {
				const restartCountdown = existing.mode === 'countdown' && currentElapsed >= currentTarget;
				await tx
					.update(activeTimers)
					.set({
						accumulatedSeconds: restartCountdown ? 0 : currentElapsed,
						segmentStartedAt: now,
						updatedAt: now
					})
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };
			}

			case 'reset':
				await tx
					.update(activeTimers)
					.set({
						accumulatedSeconds: 0,
						segmentStartedAt: null,
						targetSeconds: defaultTarget,
						updatedAt: now
					})
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };

			case 'set_mode': {
				const nextTarget =
					cmd.mode === 'countdown' && cmd.targetMinutes && cmd.targetMinutes > 0
						? cmd.resetFromNow
							? currentElapsed + Math.round(cmd.targetMinutes) * 60
							: Math.max(currentElapsed + 60, Math.round(cmd.targetMinutes) * 60)
						: currentTarget;
				const finished = cmd.mode === 'countdown' && currentElapsed >= nextTarget;
				await tx
					.update(activeTimers)
					.set({
						mode: cmd.mode,
						targetSeconds: nextTarget,
						accumulatedSeconds: finished ? currentElapsed : existing.accumulatedSeconds,
						segmentStartedAt: finished ? null : existing.segmentStartedAt,
						updatedAt: now
					})
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };
			}

			case 'extend': {
				const nextTarget = currentTarget + cmd.extraMinutes * 60;
				const wasFinished = existing.mode === 'countdown' && currentElapsed >= currentTarget;
				await tx
					.update(activeTimers)
					.set({
						mode: 'countdown',
						targetSeconds: nextTarget,
						accumulatedSeconds: wasFinished ? currentElapsed : existing.accumulatedSeconds,
						segmentStartedAt: wasFinished ? now : existing.segmentStartedAt,
						updatedAt: now
					})
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };
			}

			case 'toggle_step': {
				const nextIds = cmd.checked
					? [...new Set([...existing.checkedItemIds, cmd.stepId])]
					: existing.checkedItemIds.filter((id) => id !== cmd.stepId);
				await tx
					.update(activeTimers)
					.set({ checkedItemIds: nextIds, updatedAt: now })
					.where(and(eq(activeTimers.id, existing.id), eq(activeTimers.userId, userId)));
				return { ok: true };
			}
		}
	});
}
