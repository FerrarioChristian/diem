import { and, eq } from 'drizzle-orm';
import { db } from './index.js';
import { activities, categories } from './schema.js';

export async function verifyOwnedCategoryId(
	userId: string,
	categoryId: string | null | undefined
): Promise<string | null> {
	if (!categoryId) return null;
	const [row] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
		.limit(1);
	return row?.id ?? null;
}

export async function verifyOwnedActivityId(
	userId: string,
	activityId: string | null | undefined
): Promise<string | null> {
	if (!activityId) return null;
	const [row] = await db
		.select({ id: activities.id })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);
	return row?.id ?? null;
}
