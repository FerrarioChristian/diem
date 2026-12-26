import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { activitySchema, manualSessionFormSchema } from '#lib/schemas/activity.js';
import { todoSchema } from '#lib/schemas/todo.js';
import {
	deleteActivity,
	getActivityDetails,
	updateActivity
} from '#lib/server/services/activity.service.js';
import { listCategoriesWithCounts } from '#lib/server/services/category.service.js';
import {
	addManualSession,
	deleteSession,
	updateSession
} from '#lib/server/services/session.service.js';
import { createTodo, deleteTodo } from '#lib/server/services/todo.service.js';
import { parseFormStringArray } from '#lib/server/http/api.js';
import { listTags } from '#lib/server/services/tag.service.js';
import * as m from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ locals, params }) => {
	const user = locals.user!;
	const [activity, categories, tags] = await Promise.all([
		getActivityDetails(user.id, params.id, user.timezone),
		listCategoriesWithCounts(user.id),
		listTags(user.id)
	]);

	if (!activity) {
		throw error(404, 'Activity not found');
	}

	return { activity, categories, tags };
};

export const actions: Actions = {
	update: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const parsed = activitySchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			categoryId: fd.get('categoryId') || null,
			newCategoryName: fd.get('newCategoryName') || null,
			focusLevel: fd.get('focusLevel') || 'HIGH',
			defaultEstimatedMinutes: fd.get('defaultEstimatedMinutes') || null,
			tagNames: parseFormStringArray(fd.get('tagNames'))
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await updateActivity(locals.user!.id, params.id, parsed.data);
		if (!res.ok) return fail(404, { error: m.form_error_activity_not_found() });
		return { ok: true };
	},

	delete: async ({ locals, params }) => {
		const res = await deleteActivity(locals.user!.id, params.id);
		if (!res.ok) return fail(404, { error: m.form_error_activity_not_found() });
		throw redirect(303, '/activities');
	},

	createTodo: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const parsed = todoSchema.safeParse({
			title: fd.get('title'),
			notes: fd.get('notes') || null,
			priority: fd.get('priority') || 'NORMAL',
			estimatedMinutes: fd.get('estimatedMinutes') || null,
			plannedDate: fd.get('plannedDate') || null,
			dueDate: fd.get('dueDate') || null,
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await createTodo(locals.user!.id, params.id, parsed.data);
		if (!res.ok) return fail(404, { error: m.form_error_activity_not_found() });
		return { ok: true };
	},

	deleteTodo: async ({ locals, request }) => {
		const fd = await request.formData();
		const todoId = String(fd.get('todoId') ?? '');
		const res = await deleteTodo(locals.user!.id, todoId);
		if (!res.ok) return fail(404, { error: m.form_error_todo_not_found() });
		return { ok: true };
	},

	addSession: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const parsed = manualSessionFormSchema.safeParse({
			startAt: fd.get('startAt'),
			endAt: fd.get('endAt'),
			todoId: fd.get('todoId') || null,
			notes: fd.get('notes') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await addManualSession(locals.user!.id, {
			activityId: params.id,
			startAt: new Date(parsed.data.startAt),
			endAt: new Date(parsed.data.endAt),
			todoId: parsed.data.todoId ?? null,
			notes: parsed.data.notes
		});
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	editSession: async ({ locals, request }) => {
		const fd = await request.formData();
		const sessionId = String(fd.get('sessionId') ?? '');
		const parsed = manualSessionFormSchema.safeParse({
			startAt: fd.get('startAt'),
			endAt: fd.get('endAt'),
			todoId: fd.get('todoId') || null,
			notes: fd.get('notes') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await updateSession(locals.user!.id, sessionId, {
			startAt: new Date(parsed.data.startAt),
			endAt: new Date(parsed.data.endAt),
			todoId: parsed.data.todoId ?? null,
			notes: parsed.data.notes
		});
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	deleteSession: async ({ locals, request }) => {
		const fd = await request.formData();
		const sessionId = String(fd.get('sessionId') ?? '');
		const res = await deleteSession(locals.user!.id, sessionId);
		if (!res.ok) return fail(404, { error: m.form_error_session_not_found() });
		return { ok: true };
	}
};
