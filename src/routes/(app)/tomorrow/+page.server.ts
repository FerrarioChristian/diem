import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { todoSchema } from '#lib/schemas/todo.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { createPlanItem, deletePlanItem } from '#lib/server/services/calendar.service.js';
import {
	postponeRoutine,
	pullRoutineToDate,
	skipRoutineOccurrence
} from '#lib/server/services/routine.service.js';
import { getTomorrowPlannerData } from '#lib/server/services/tomorrow.service.js';
import { createTodo } from '#lib/server/services/todo.service.js';
import { addDays } from '#lib/utils/date.js';

export const load: PageServerLoad = async ({ locals }) => {
	const tomorrow = await getTomorrowPlannerData(locals.user!);
	return { tomorrow };
};

export const actions: Actions = {
	createTomorrowTodo: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const activityId = String(fd.get('activityId') ?? '').trim();
		if (!activityId) return fail(400, { error: 'Select an activity' });

		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const tomorrowStr = addDays(activeDateStr, 1);

		const parsed = todoSchema.safeParse({
			title: fd.get('title'),
			notes: fd.get('notes') || null,
			estimatedMinutes: fd.get('estimatedMinutes') || null,
			plannedDate: tomorrowStr,
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('startTime') || null
		});

		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid todo' });
		}

		const res = await createTodo(user.id, activityId, parsed.data);
		if (!res.ok) return fail(404, { error: 'Activity not found' });
		return { ok: true };
	},

	createTomorrowPlan: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const tomorrowStr = addDays(activeDateStr, 1);

		const rawType = String(fd.get('itemType') ?? 'EVENT');
		const itemType = rawType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT';
		const activityId = String(fd.get('activityId') ?? '').trim() || null;
		const title = String(fd.get('title') ?? '').trim();

		if (itemType === 'WORK_TARGET') {
			if (!activityId) return fail(400, { error: 'Select an activity' });
		} else if (!title) {
			return fail(400, { error: 'Title is required' });
		}

		const rawMinutes = String(fd.get('durationMinutes') ?? fd.get('estimatedMinutes') ?? '').trim();
		const parsedMinutes = rawMinutes ? Math.round(Number(rawMinutes)) : null;
		const plannedMinutes =
			parsedMinutes && Number.isFinite(parsedMinutes) && parsedMinutes > 0
				? Math.min(720, parsedMinutes)
				: itemType === 'WORK_TARGET'
					? 60
					: null;

		const rawTime = String(fd.get('startTime') ?? '').trim();
		const startTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : null;
		const categoryId = String(fd.get('categoryId') ?? '').trim() || null;
		const notes = String(fd.get('notes') ?? '').trim() || null;

		await createPlanItem(user.id, {
			date: tomorrowStr,
			title,
			itemType,
			plannedMinutes,
			activityId: itemType === 'WORK_TARGET' ? activityId : null,
			categoryId: itemType === 'EVENT' ? categoryId : null,
			startTime,
			notes
		});

		return { ok: true };
	},

	postponeRoutine: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const explicitDate = String(fd.get('untilDate') ?? '').trim();
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const tomorrowStr = addDays(activeDateStr, 1);
		const untilDate = /^\d{4}-\d{2}-\d{2}$/.test(explicitDate)
			? explicitDate
			: addDays(tomorrowStr, 1);

		const res = await postponeRoutine(user.id, id, untilDate);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	skipRoutine: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const targetDate = String(fd.get('targetDate') ?? '').trim();
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(targetDate) ? targetDate : addDays(activeDateStr, 1);

		const res = await skipRoutineOccurrence(user.id, id, user.timezone, dateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	pullRoutine: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const tomorrowStr = addDays(activeDateStr, 1);

		const res = await pullRoutineToDate(user.id, id, tomorrowStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	deletePlanItem: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await deletePlanItem(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: 'Plan item not found' });
		return { ok: true };
	}
};
