import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { todoChecklistCommandSchema } from '#lib/schemas/todo.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { mutateTodoChecklist } from '#lib/server/services/todo.service.js';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const todoId = requireUuidParam(params.id, 'todo id');
	if (!todoId.ok) return todoId.response;

	const body = await parseJsonBody(request, todoChecklistCommandSchema);
	if (!body.ok) return body.response;

	const result = await mutateTodoChecklist(auth.data.id, todoId.data, body.data);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true, ...(result.item ? { item: result.item } : {}) });
};
