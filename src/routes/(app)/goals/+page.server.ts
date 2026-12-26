import { fail } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import { goalSchema } from '#lib/schemas/goal.js';
import {
	createGoal,
	deleteGoal,
	listGoalsWithProgress,
	updateGoal
} from '#lib/server/services/goal.service.js';
import * as m from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	const [goals, userCategories, userActivities] = await Promise.all([
		listGoalsWithProgress(user.id, user.timezone),
		db
			.select({ id: categories.id, name: categories.name })
			.from(categories)
			.where(eq(categories.userId, user.id))
			.orderBy(asc(categories.name)),
		db
			.select({ id: activities.id, name: activities.name })
			.from(activities)
			.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name))
	]);

	return {
		goals,
		categories: userCategories,
		activities: userActivities
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const fd = await request.formData();
		const parsed = goalSchema.safeParse({
			period: fd.get('period'),
			goalType: fd.get('goalType') || 'TARGET',
			scope: fd.get('scope'),
			categoryId: fd.get('categoryId') || null,
			activityId: fd.get('activityId') || null,
			hours: fd.get('hours'),
			minutes: fd.get('minutes') || 0
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await createGoal(locals.user!.id, {
			period: parsed.data.period,
			goalType: parsed.data.goalType,
			scope: parsed.data.scope,
			categoryId: parsed.data.categoryId,
			activityId: parsed.data.activityId,
			targetMinutes: parsed.data.hours * 60 + parsed.data.minutes
		});
		if (!res.ok) return fail(400, { error: m.form_error_goal_scope_invalid() });
		return { ok: true };
	},

	update: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const parsed = goalSchema.safeParse({
			period: fd.get('period'),
			goalType: fd.get('goalType') || 'TARGET',
			scope: fd.get('scope'),
			categoryId: fd.get('categoryId') || null,
			activityId: fd.get('activityId') || null,
			hours: fd.get('hours'),
			minutes: fd.get('minutes') || 0
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await updateGoal(locals.user!.id, id, {
			period: parsed.data.period,
			goalType: parsed.data.goalType,
			scope: parsed.data.scope,
			categoryId: parsed.data.categoryId,
			activityId: parsed.data.activityId,
			targetMinutes: parsed.data.hours * 60 + parsed.data.minutes
		});
		if (!res.ok) return fail(404, { error: m.form_error_goal_not_found() });
		return { ok: true };
	},

	delete: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await deleteGoal(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: m.form_error_goal_not_found() });
		return { ok: true };
	}
};
