import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { todoSchema } from '#lib/schemas/todo.js';
import {
	deleteTodo,
	getTodoDetails,
	toggleTodoStatus,
	updateTodo
} from '#lib/server/services/todo.service.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';

export const load: PageServerLoad = async ({ locals, params }) => {
	const detail = await getTodoDetails(locals.user!.id, params.todoId);
	if (!detail || detail.todo.activityId !== params.id) {
		throw error(404, 'Todo not found');
	}

	const todayStr = resolveActiveDay(
		new Date(),
		locals.user!.timezone,
		locals.user!.wakeTime,
		locals.user!.bedTime
	).activeDateStr;
	return { detail, todayStr };
};

export const actions: Actions = {
	update: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const focusRaw = String(fd.get('focusLevelOverride') ?? '').trim();
		const parsed = todoSchema.safeParse({
			title: fd.get('title'),
			notes: fd.get('notes') || null,
			estimatedMinutes: fd.get('estimatedMinutes') || null,
			plannedDate: fd.get('plannedDate') || null,
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null,
			focusLevelOverride:
				focusRaw === 'LOW' || focusRaw === 'MEDIUM' || focusRaw === 'HIGH' ? focusRaw : null
		});

		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid todo data' });
		}

		const res = await updateTodo(locals.user!.id, params.todoId, parsed.data);
		if (!res.ok) return fail(404, { error: 'Todo not found' });
		return { ok: true };
	},

	toggle: async ({ locals, params }) => {
		const res = await toggleTodoStatus(locals.user!.id, params.todoId);
		if (!res.ok) return fail(404, { error: 'Todo not found' });
		return { ok: true, status: res.status };
	},

	delete: async ({ locals, params }) => {
		const res = await deleteTodo(locals.user!.id, params.todoId);
		if (!res.ok) return fail(404, { error: 'Todo not found' });
		throw redirect(303, `/activities/${params.id}`);
	}
};
