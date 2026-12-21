import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getTodayCommandCenter } from '#lib/server/services/today.service.js';
import { startActivitySession, stopActivitySession } from '#lib/server/services/session.service.js';
import {
	completeRoutine,
	postponeRoutine,
	pullRoutineToToday,
	skipRoutineOccurrence
} from '#lib/server/services/routine.service.js';
import { postponeTodo, toggleTodoStatus } from '#lib/server/services/todo.service.js';
import { deletePlanItem, togglePlanItem } from '#lib/server/services/calendar.service.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { addDays } from '#lib/utils/date.js';

export const load: PageServerLoad = async ({ locals }) => {
	const today = await getTodayCommandCenter(locals.user!);
	return { today };
};

export const actions: Actions = {
	startSession: async ({ locals, request }) => {
		const fd = await request.formData();
		const activityId = String(fd.get('activityId') ?? '');
		const res = await startActivitySession(locals.user!.id, activityId);
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	stopSession: async ({ locals, request }) => {
		const fd = await request.formData();
		const activityId = String(fd.get('activityId') ?? '');
		const res = await stopActivitySession(locals.user!.id, activityId);
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	complete: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const rawDur = fd.get('actualDurationSeconds');
		const actualDurationSeconds = rawDur ? Number(rawDur) : null;
		const notes = fd.get('notes') ? String(fd.get('notes')) : null;
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await completeRoutine(user.id, user.timezone, {
			routineId: id,
			activeDateStr,
			actualDurationSeconds:
				actualDurationSeconds && Number.isFinite(actualDurationSeconds)
					? actualDurationSeconds
					: null,
			notes
		});
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	postpone: async ({ locals, request }) => {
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
		const untilDate = /^\d{4}-\d{2}-\d{2}$/.test(explicitDate)
			? explicitDate
			: addDays(activeDateStr, 1);
		const res = await postponeRoutine(user.id, id, untilDate);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	skip: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await skipRoutineOccurrence(user.id, id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	pullToToday: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await pullRoutineToToday(user.id, id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	toggleTodo: async ({ locals, request }) => {
		const fd = await request.formData();
		const todoId = String(fd.get('todoId') ?? '');
		const res = await toggleTodoStatus(locals.user!.id, todoId);
		if (!res.ok) return fail(404, { error: 'Todo not found' });
		return { ok: true };
	},

	postponeTodo: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const todoId = String(fd.get('todoId') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await postponeTodo(user.id, todoId, addDays(activeDateStr, 1));
		if (!res.ok) return fail(404, { error: 'Todo not found' });
		return { ok: true };
	},

	togglePlanItem: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await togglePlanItem(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: 'Plan item not found' });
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
