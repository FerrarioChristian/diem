import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createTodoApiSchema } from '#lib/schemas/todo.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { createTodo } from '#lib/server/services/todo.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, createTodoApiSchema);
	if (!body.ok) return body.response;

	const { activityId, ...todoData } = body.data;
	const res = await createTodo(auth.data.id, activityId, todoData);
	if (!res.ok) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json({ ok: true, id: res.id }, { status: 201 });
};
