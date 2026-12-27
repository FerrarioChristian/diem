import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import type { CategoryColor, CategoryIconKey } from '#lib/domain/category.js';

export interface CategoryWithCount {
	id: string;
	name: string;
	color: string;
	icon: string;
	activityCount: number;
	createdAt: string;
}

export async function listCategoriesWithCounts(userId: string): Promise<CategoryWithCount[]> {
	const rows = await db
		.select({
			id: categories.id,
			name: categories.name,
			color: categories.color,
			icon: categories.icon,
			createdAt: categories.createdAt,
			activityCount: sql<number>`count(${activities.id})::int`
		})
		.from(categories)
		.leftJoin(
			activities,
			and(eq(activities.categoryId, categories.id), isNull(activities.archivedAt))
		)
		.where(eq(categories.userId, userId))
		.groupBy(categories.id)
		.orderBy(asc(categories.name));

	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		color: r.color,
		icon: r.icon,
		activityCount: r.activityCount,
		createdAt: r.createdAt.toISOString()
	}));
}

export async function createCategory(
	userId: string,
	input: { name: string; color: CategoryColor; icon?: CategoryIconKey }
): Promise<{ ok: true; id: string } | { ok: false; error: 'DUPLICATE' }> {
	const trimmed = input.name.trim();
	const [existing] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.userId, userId), eq(categories.name, trimmed)))
		.limit(1);

	if (existing) return { ok: false, error: 'DUPLICATE' };

	const [created] = await db
		.insert(categories)
		.values({
			userId,
			name: trimmed,
			color: input.color,
			icon: input.icon ?? 'folder'
		})
		.returning({ id: categories.id });

	return { ok: true, id: created.id };
}

export async function getOrCreateCategory(
	userId: string,
	name: string,
	color: CategoryColor = 'blue',
	icon: CategoryIconKey = 'folder'
): Promise<string> {
	const trimmed = name.trim();
	const [existing] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.userId, userId), eq(categories.name, trimmed)))
		.limit(1);

	if (existing) return existing.id;

	const [created] = await db
		.insert(categories)
		.values({ userId, name: trimmed, color, icon })
		.returning({ id: categories.id });

	return created.id;
}

export async function updateCategory(
	userId: string,
	categoryId: string,
	input: { name: string; color: CategoryColor; icon?: CategoryIconKey }
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'DUPLICATE' }> {
	const trimmed = input.name.trim();

	const [duplicate] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.userId, userId), eq(categories.name, trimmed)))
		.limit(1);

	if (duplicate && duplicate.id !== categoryId) {
		return { ok: false, error: 'DUPLICATE' };
	}

	const updated = await db
		.update(categories)
		.set({
			name: trimmed,
			color: input.color,
			...(input.icon ? { icon: input.icon } : {})
		})
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
		.returning({ id: categories.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function deleteCategory(
	userId: string,
	categoryId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(categories)
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
		.returning({ id: categories.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
