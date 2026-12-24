import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { verifyOwnedCategoryId } from '#lib/server/db/ownership.js';
import {
	categories,
	routineGroupMemberships,
	routineGroups,
	routines,
	type TimeSlot
} from '#lib/server/db/schema.js';

export interface RoutineGroupView {
	id: string;
	name: string;
	description: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	defaultTimeSlot: TimeSlot;
	preferredTime: string | null;
	sortOrder: number;
	routineCount: number;
}

export async function listRoutineGroups(userId: string): Promise<RoutineGroupView[]> {
	const [groupRows, countRows] = await Promise.all([
		db
			.select({
				id: routineGroups.id,
				name: routineGroups.name,
				description: routineGroups.description,
				categoryId: routineGroups.categoryId,
				categoryName: categories.name,
				categoryColor: categories.color,
				categoryIcon: categories.icon,
				defaultTimeSlot: routineGroups.defaultTimeSlot,
				preferredTime: routineGroups.preferredTime,
				sortOrder: routineGroups.sortOrder
			})
			.from(routineGroups)
			.leftJoin(categories, eq(routineGroups.categoryId, categories.id))
			.where(eq(routineGroups.userId, userId))
			.orderBy(asc(routineGroups.sortOrder), asc(routineGroups.name)),
		db
			.select({
				groupId: routineGroupMemberships.groupId,
				count: sql<number>`count(distinct ${routineGroupMemberships.routineId})::int`
			})
			.from(routineGroupMemberships)
			.innerJoin(routines, eq(routineGroupMemberships.routineId, routines.id))
			.where(and(eq(routines.userId, userId), isNull(routines.archivedAt)))
			.groupBy(routineGroupMemberships.groupId)
	]);

	const counts = new Map(countRows.map((c) => [c.groupId, c.count]));
	return groupRows.map((g) => ({
		id: g.id,
		name: g.name,
		description: g.description,
		categoryId: g.categoryId,
		categoryName: g.categoryName,
		categoryColor: g.categoryColor ?? 'slate',
		categoryIcon: g.categoryIcon ?? 'folder',
		defaultTimeSlot: g.defaultTimeSlot,
		preferredTime: g.preferredTime,
		sortOrder: g.sortOrder,
		routineCount: counts.get(g.id) ?? 0
	}));
}

export async function getOrCreateRoutineGroup(
	userId: string,
	name: string,
	opts?: { categoryId?: string | null; defaultTimeSlot?: TimeSlot }
): Promise<string> {
	const trimmed = name.trim();
	const [existing] = await db
		.select({ id: routineGroups.id })
		.from(routineGroups)
		.where(and(eq(routineGroups.userId, userId), eq(routineGroups.name, trimmed)))
		.limit(1);

	if (existing) return existing.id;

	const safeCategoryId = await verifyOwnedCategoryId(userId, opts?.categoryId);
	const existingAll = await db
		.select({ sortOrder: routineGroups.sortOrder })
		.from(routineGroups)
		.where(eq(routineGroups.userId, userId));
	const nextSort =
		existingAll.length > 0 ? Math.max(...existingAll.map((g) => g.sortOrder)) + 1 : 0;

	const [created] = await db
		.insert(routineGroups)
		.values({
			userId,
			name: trimmed,
			categoryId: safeCategoryId,
			defaultTimeSlot: opts?.defaultTimeSlot ?? 'FLEXIBLE',
			sortOrder: nextSort
		})
		.returning({ id: routineGroups.id });

	return created.id;
}

export async function createRoutineGroup(
	userId: string,
	input: {
		name: string;
		description?: string | null;
		categoryId?: string | null;
		defaultTimeSlot?: TimeSlot;
		preferredTime?: string | null;
	}
): Promise<{ ok: true; id: string } | { ok: false; error: 'DUPLICATE_NAME' }> {
	const trimmed = input.name.trim();
	const [existing] = await db
		.select({ id: routineGroups.id })
		.from(routineGroups)
		.where(and(eq(routineGroups.userId, userId), eq(routineGroups.name, trimmed)))
		.limit(1);

	if (existing) return { ok: false, error: 'DUPLICATE_NAME' };

	const safeCategoryId = await verifyOwnedCategoryId(userId, input.categoryId);
	const existingAll = await db
		.select({ sortOrder: routineGroups.sortOrder })
		.from(routineGroups)
		.where(eq(routineGroups.userId, userId));
	const nextSort =
		existingAll.length > 0 ? Math.max(...existingAll.map((g) => g.sortOrder)) + 1 : 0;

	const [created] = await db
		.insert(routineGroups)
		.values({
			userId,
			name: trimmed,
			description: input.description?.trim() || null,
			categoryId: safeCategoryId,
			defaultTimeSlot: input.defaultTimeSlot ?? 'FLEXIBLE',
			preferredTime: input.preferredTime?.trim() || null,
			sortOrder: nextSort
		})
		.returning({ id: routineGroups.id });

	return { ok: true, id: created.id };
}

export async function updateRoutineGroup(
	userId: string,
	groupId: string,
	input: {
		name: string;
		description?: string | null;
		categoryId?: string | null;
		defaultTimeSlot?: TimeSlot;
		preferredTime?: string | null;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'DUPLICATE_NAME' }> {
	const trimmed = input.name.trim();
	const [conflict] = await db
		.select({ id: routineGroups.id })
		.from(routineGroups)
		.where(and(eq(routineGroups.userId, userId), eq(routineGroups.name, trimmed)))
		.limit(1);

	if (conflict && conflict.id !== groupId) {
		return { ok: false, error: 'DUPLICATE_NAME' };
	}

	const safeCategoryId = await verifyOwnedCategoryId(userId, input.categoryId);
	const updated = await db
		.update(routineGroups)
		.set({
			name: trimmed,
			description: input.description?.trim() || null,
			categoryId: safeCategoryId,
			defaultTimeSlot: input.defaultTimeSlot ?? 'FLEXIBLE',
			preferredTime: input.preferredTime?.trim() || null
		})
		.where(and(eq(routineGroups.id, groupId), eq(routineGroups.userId, userId)))
		.returning({ id: routineGroups.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

/**
 * Deletes a routine group. Routines themselves are NEVER deleted:
 * - If `reassignToGroupId` is provided, memberships move to the target group.
 * - Otherwise memberships are removed via cascade, leaving routines intact (in other groups or standalone).
 */
export async function deleteRoutineGroup(
	userId: string,
	groupId: string,
	reassignToGroupId?: string | null
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'INVALID_TARGET' }> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ id: routineGroups.id })
			.from(routineGroups)
			.where(and(eq(routineGroups.id, groupId), eq(routineGroups.userId, userId)))
			.limit(1);

		if (!existing) return { ok: false, error: 'NOT_FOUND' };

		if (reassignToGroupId && reassignToGroupId !== groupId) {
			const [target] = await tx
				.select({ id: routineGroups.id })
				.from(routineGroups)
				.where(and(eq(routineGroups.id, reassignToGroupId), eq(routineGroups.userId, userId)))
				.limit(1);
			if (!target) return { ok: false, error: 'INVALID_TARGET' };

			const memberRows = await tx
				.select({
					routineId: routineGroupMemberships.routineId,
					sortOrder: routineGroupMemberships.sortOrder
				})
				.from(routineGroupMemberships)
				.innerJoin(routines, eq(routineGroupMemberships.routineId, routines.id))
				.where(and(eq(routineGroupMemberships.groupId, groupId), eq(routines.userId, userId)));

			if (memberRows.length > 0) {
				await tx
					.insert(routineGroupMemberships)
					.values(
						memberRows.map((m) => ({
							routineId: m.routineId,
							groupId: target.id,
							sortOrder: m.sortOrder
						}))
					)
					.onConflictDoNothing();
			}
		}

		await tx
			.delete(routineGroups)
			.where(and(eq(routineGroups.id, groupId), eq(routineGroups.userId, userId)));

		return { ok: true };
	});
}
