import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activityTodos, dailyPlanItems, routines } from '#lib/server/db/schema.js';

export type PlannerItemKind = 'TODO' | 'PLAN' | 'ROUTINE';

export async function setPlannerItemAllowOverlap(params: {
	userId: string;
	kind: PlannerItemKind;
	id: string;
	allowOverlap: boolean;
}): Promise<void> {
	const { userId, kind, id, allowOverlap } = params;

	if (kind === 'TODO') {
		await db
			.update(activityTodos)
			.set({ allowOverlap })
			.where(and(eq(activityTodos.id, id), eq(activityTodos.userId, userId)));
	} else if (kind === 'PLAN') {
		await db
			.update(dailyPlanItems)
			.set({ allowOverlap })
			.where(and(eq(dailyPlanItems.id, id), eq(dailyPlanItems.userId, userId)));
	} else {
		await db
			.update(routines)
			.set({ allowOverlap })
			.where(and(eq(routines.id, id), eq(routines.userId, userId)));
	}
}

export async function batchReschedulePlannerItems(
	userId: string,
	updates: Array<{ kind: PlannerItemKind; id: string; time: string | null }>
): Promise<number> {
	if (updates.length === 0) return 0;

	const todoUpdates: Array<{ id: string; time: string | null }> = [];
	const planUpdates: Array<{ id: string; time: string | null }> = [];
	const routineUpdates: Array<{ id: string; time: string | null }> = [];

	for (const entry of updates) {
		if (entry.kind === 'TODO') todoUpdates.push({ id: entry.id, time: entry.time });
		else if (entry.kind === 'PLAN') planUpdates.push({ id: entry.id, time: entry.time });
		else routineUpdates.push({ id: entry.id, time: entry.time });
	}

	await db.transaction(async (tx) => {
		if (todoUpdates.length > 0) {
			const values = sql.join(
				todoUpdates.map((u) => sql`(${u.id}::uuid, ${u.time}::varchar)`),
				sql`, `
			);
			await tx.execute(sql`
				UPDATE activity_todos AS t
				SET preferred_time = v.time
				FROM (VALUES ${values}) AS v(id, time)
				WHERE t.id = v.id AND t.user_id = ${userId}::uuid
			`);
		}

		if (planUpdates.length > 0) {
			const values = sql.join(
				planUpdates.map((u) => sql`(${u.id}::uuid, ${u.time}::varchar)`),
				sql`, `
			);
			await tx.execute(sql`
				UPDATE daily_plan_items AS t
				SET start_time = v.time
				FROM (VALUES ${values}) AS v(id, time)
				WHERE t.id = v.id AND t.user_id = ${userId}::uuid
			`);
		}

		if (routineUpdates.length > 0) {
			const values = sql.join(
				routineUpdates.map((u) => sql`(${u.id}::uuid, ${u.time}::varchar)`),
				sql`, `
			);
			await tx.execute(sql`
				UPDATE routines AS t
				SET preferred_time = v.time
				FROM (VALUES ${values}) AS v(id, time)
				WHERE t.id = v.id AND t.user_id = ${userId}::uuid
			`);
		}
	});

	return updates.length;
}

export async function reorderPlannerItems(
	userId: string,
	items: Array<{ kind: 'TODO' | 'PLAN'; id: string }>
): Promise<void> {
	if (items.length === 0) return;

	const todoOrders: Array<{ id: string; sortOrder: number }> = [];
	const planOrders: Array<{ id: string; sortOrder: number }> = [];

	for (let idx = 0; idx < items.length; idx++) {
		const entry = items[idx];
		if (entry.kind === 'TODO') todoOrders.push({ id: entry.id, sortOrder: idx });
		else planOrders.push({ id: entry.id, sortOrder: idx });
	}

	await db.transaction(async (tx) => {
		if (todoOrders.length > 0) {
			const values = sql.join(
				todoOrders.map((u) => sql`(${u.id}::uuid, ${u.sortOrder}::int)`),
				sql`, `
			);
			await tx.execute(sql`
				UPDATE activity_todos AS t
				SET sort_order = v.sort_order
				FROM (VALUES ${values}) AS v(id, sort_order)
				WHERE t.id = v.id AND t.user_id = ${userId}::uuid
			`);
		}

		if (planOrders.length > 0) {
			const values = sql.join(
				planOrders.map((u) => sql`(${u.id}::uuid, ${u.sortOrder}::int)`),
				sql`, `
			);
			await tx.execute(sql`
				UPDATE daily_plan_items AS t
				SET sort_order = v.sort_order
				FROM (VALUES ${values}) AS v(id, sort_order)
				WHERE t.id = v.id AND t.user_id = ${userId}::uuid
			`);
		}
	});
}
