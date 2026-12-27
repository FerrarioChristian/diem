import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { pauseSessionTimer, resumeSessionTimer } from '#lib/server/services/session.service.js';

const pauseActionSchema = z.object({
	action: z.enum(['pause', 'resume'])
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const targetId = requireUuidParam(params.activityId, 'target id');
	if (!targetId.ok) return targetId.response;

	const body = await parseJsonBody(request, pauseActionSchema, 'Invalid timer action');
	if (!body.ok) return body.response;

	const result =
		body.data.action === 'pause'
			? await pauseSessionTimer(auth.data.id, targetId.data)
			: await resumeSessionTimer(auth.data.id, targetId.data);

	if (!result.ok) {
		return json({ error: 'No active timer found' }, { status: 404 });
	}

	return json({ ok: true, action: body.data.action });
};
