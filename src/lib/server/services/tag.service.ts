import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activities, activityTags, routines, routineTags, tags } from '#lib/server/db/schema.js';
import { CATEGORY_COLORS } from '#lib/domain/category.js';

export interface TagRef {
	id: string;
	name: string;
	color: string;
}

export interface TagWithCounts extends TagRef {
	activityCount: number;
	routineCount: number;
	totalCount: number;
}

export function normalizeTagName(raw: string): string {
	return raw.trim().replace(/^#+/, '').trim().toLowerCase();
}

export async function listTags(userId: string): Promise<TagRef[]> {
	return db
		.select({ id: tags.id, name: tags.name, color: tags.color })
		.from(tags)
		.where(eq(tags.userId, userId))
		.orderBy(asc(tags.name));
}

export async function listTagsWithCounts(userId: string): Promise<TagWithCounts[]> {
	const [tagRows, actCounts, rtCounts] = await Promise.all([
		db
			.select({ id: tags.id, name: tags.name, color: tags.color })
			.from(tags)
			.where(eq(tags.userId, userId))
			.orderBy(asc(tags.name)),
		db
			.select({
				tagId: activityTags.tagId,
				count: sql<number>`count(*)::int`
			})
			.from(activityTags)
			.innerJoin(activities, eq(activityTags.activityId, activities.id))
			.where(eq(activities.userId, userId))
			.groupBy(activityTags.tagId),
		db
			.select({
				tagId: routineTags.tagId,
				count: sql<number>`count(*)::int`
			})
			.from(routineTags)
			.innerJoin(routines, eq(routineTags.routineId, routines.id))
			.where(eq(routines.userId, userId))
			.groupBy(routineTags.tagId)
	]);

	const actMap = new Map(actCounts.map((c) => [c.tagId, c.count]));
	const rtMap = new Map(rtCounts.map((c) => [c.tagId, c.count]));

	return tagRows.map((t) => {
		const activityCount = actMap.get(t.id) ?? 0;
		const routineCount = rtMap.get(t.id) ?? 0;
		return {
			...t,
			activityCount,
			routineCount,
			totalCount: activityCount + routineCount
		};
	});
}

/**
 * Resolves a list of tag names into owned Tag IDs, auto-creating any new tags cleanly.
 */
export async function resolveOrCreateTagIds(userId: string, rawNames: string[]): Promise<string[]> {
	const normalized = [...new Set(rawNames.map(normalizeTagName).filter((n) => n.length > 0))];
	if (normalized.length === 0) return [];

	const existing = await db
		.select({ id: tags.id, name: tags.name })
		.from(tags)
		.where(and(eq(tags.userId, userId), inArray(tags.name, normalized)));

	const byName = new Map(existing.map((e) => [e.name, e.id]));
	const missing = normalized.filter((n) => !byName.has(n));

	if (missing.length > 0) {
		const inserted = await db
			.insert(tags)
			.values(
				missing.map((name, idx) => ({
					userId,
					name,
					color: CATEGORY_COLORS[(existing.length + idx) % CATEGORY_COLORS.length]
				}))
			)
			.onConflictDoNothing()
			.returning({ id: tags.id, name: tags.name });

		for (const row of inserted) {
			byName.set(row.name, row.id);
		}

		// Re-fetch any concurrent inserts
		if (inserted.length < missing.length) {
			const refetch = await db
				.select({ id: tags.id, name: tags.name })
				.from(tags)
				.where(and(eq(tags.userId, userId), inArray(tags.name, missing)));
			for (const row of refetch) {
				byName.set(row.name, row.id);
			}
		}
	}

	return normalized.map((n) => byName.get(n)).filter((id): id is string => Boolean(id));
}

export async function listTagsForActivities(
	userId: string,
	activityIds: string[]
): Promise<Map<string, TagRef[]>> {
	const map = new Map<string, TagRef[]>();
	if (activityIds.length === 0) return map;

	const rows = await db
		.select({
			activityId: activityTags.activityId,
			id: tags.id,
			name: tags.name,
			color: tags.color
		})
		.from(activityTags)
		.innerJoin(tags, eq(activityTags.tagId, tags.id))
		.where(and(eq(tags.userId, userId), inArray(activityTags.activityId, activityIds)))
		.orderBy(asc(tags.name));

	for (const r of rows) {
		const list = map.get(r.activityId) ?? [];
		list.push({ id: r.id, name: r.name, color: r.color });
		map.set(r.activityId, list);
	}
	return map;
}

export async function listTagsForRoutines(
	userId: string,
	routineIds: string[]
): Promise<Map<string, TagRef[]>> {
	const map = new Map<string, TagRef[]>();
	if (routineIds.length === 0) return map;

	const rows = await db
		.select({
			routineId: routineTags.routineId,
			id: tags.id,
			name: tags.name,
			color: tags.color
		})
		.from(routineTags)
		.innerJoin(tags, eq(routineTags.tagId, tags.id))
		.where(and(eq(tags.userId, userId), inArray(routineTags.routineId, routineIds)))
		.orderBy(asc(tags.name));

	for (const r of rows) {
		const list = map.get(r.routineId) ?? [];
		list.push({ id: r.id, name: r.name, color: r.color });
		map.set(r.routineId, list);
	}
	return map;
}

export async function createTag(
	userId: string,
	input: { name: string; color?: string }
): Promise<{ ok: true; id: string } | { ok: false; error: 'DUPLICATE' }> {
	const name = normalizeTagName(input.name);
	const [existing] = await db
		.select({ id: tags.id })
		.from(tags)
		.where(and(eq(tags.userId, userId), eq(tags.name, name)))
		.limit(1);

	if (existing) return { ok: false, error: 'DUPLICATE' };

	const [created] = await db
		.insert(tags)
		.values({
			userId,
			name,
			color: input.color ?? 'slate'
		})
		.returning({ id: tags.id });

	return { ok: true, id: created.id };
}

export async function updateTag(
	userId: string,
	tagId: string,
	input: { name: string; color?: string }
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'DUPLICATE' }> {
	const name = normalizeTagName(input.name);
	const [conflict] = await db
		.select({ id: tags.id })
		.from(tags)
		.where(and(eq(tags.userId, userId), eq(tags.name, name)))
		.limit(1);

	if (conflict && conflict.id !== tagId) return { ok: false, error: 'DUPLICATE' };

	const updated = await db
		.update(tags)
		.set({ name, ...(input.color ? { color: input.color } : {}) })
		.where(and(eq(tags.id, tagId), eq(tags.userId, userId)))
		.returning({ id: tags.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function deleteTag(
	userId: string,
	tagId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(tags)
		.where(and(eq(tags.id, tagId), eq(tags.userId, userId)))
		.returning({ id: tags.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
