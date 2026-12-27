import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities } from '#lib/server/db/schema.js';
import { routineSchema } from '#lib/schemas/routine.js';
import { listCategoriesWithCounts } from '#lib/server/services/category.service.js';
import { listRoutineGroups } from '#lib/server/services/routine-group.service.js';
import { listTags } from '#lib/server/services/tag.service.js';
import {
	deleteRoutine,
	getRoutineDetails,
	updateRoutine
} from '#lib/server/services/routine.service.js';
import { parseFormJsonArray } from '#lib/server/http/api.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import * as m from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ locals, params }) => {
	const user = locals.user!;
	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);
	const [detail, groups, userActivities, userCategories, tags] = await Promise.all([
		getRoutineDetails(user.id, params.id, user.timezone, activeDateStr),
		listRoutineGroups(user.id),
		db
			.select({ id: activities.id, name: activities.name })
			.from(activities)
			.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name)),
		listCategoriesWithCounts(user.id),
		listTags(user.id)
	]);

	if (!detail) {
		throw error(404, 'Routine not found');
	}

	return {
		detail,
		groups,
		activities: userActivities,
		categories: userCategories,
		tags
	};
};

export const actions: Actions = {
	update: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const parsed = routineSchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			groupIds: parseFormJsonArray<string>(fd.get('groupIds'), []),
			newGroupName: fd.get('newGroupName') || null,
			categoryId: fd.get('categoryId') || null,
			focusLevel: fd.get('focusLevel') || 'LOW',
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null,
			estimatedMinutes: fd.get('estimatedMinutes'),
			recurrenceType: fd.get('recurrenceType') || 'DAYS_INTERVAL',
			frequencyDays: fd.get('frequencyDays') || null,
			targetDaysOfWeek: parseFormJsonArray<number>(fd.get('targetDaysOfWeek'), []),
			targetDayOfMonth: fd.get('targetDayOfMonth') || null,
			activityId: fd.get('activityId') || null,
			checklistItems: parseFormJsonArray<string>(fd.get('checklistItems'), []),
			tagNames: parseFormJsonArray<string>(fd.get('tagNames'), [])
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await updateRoutine(locals.user!.id, params.id, parsed.data);
		if (!res.ok) return fail(404, { error: m.form_error_routine_not_found() });
		return { ok: true };
	},

	delete: async ({ locals, params }) => {
		const res = await deleteRoutine(locals.user!.id, params.id);
		if (!res.ok) return fail(404, { error: m.form_error_routine_not_found() });
		throw redirect(303, '/routines');
	}
};
