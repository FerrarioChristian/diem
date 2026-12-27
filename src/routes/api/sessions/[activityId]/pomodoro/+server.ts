import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { updatePomodoroSchema } from '#lib/schemas/todo.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { updateSessionPomodoro } from '#lib/server/services/session.service.js';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const targetId = requireUuidParam(params.activityId, 'target id');
	if (!targetId.ok) return targetId.response;

	const body = await parseJsonBody(request, updatePomodoroSchema);
	if (!body.ok) return body.response;

	const result = await updateSessionPomodoro(auth.data.id, targetId.data, body.data);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true });
};
