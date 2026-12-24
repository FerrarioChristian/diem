import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { stopSessionWrapUpSchema } from '#lib/schemas/todo.js';
import { parseOptionalJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { stopActivitySession } from '#lib/server/services/session.service.js';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const targetId = requireUuidParam(params.activityId, 'target id');
	if (!targetId.ok) return targetId.response;

	const body = await parseOptionalJsonBody(request, stopSessionWrapUpSchema, {});
	if (!body.ok) return body.response;

	const wrapUpOpts = Object.keys(body.data).length > 0 ? body.data : undefined;
	const result = await stopActivitySession(auth.data.id, targetId.data, wrapUpOpts);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true, sessionId: result.sessionId });
};
