import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { toggleTodoStatus } from '#lib/server/services/todo.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'todo id');
	if (!id.ok) return id.response;

	const res = await toggleTodoStatus(auth.data.id, id.data);
	if (!res.ok) {
		return json({ error: 'Todo not found' }, { status: 404 });
	}

	return json({ ok: true, status: res.status });
};
