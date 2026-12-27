import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { updateEstimateSchema } from '#lib/schemas/routine.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { updateRoutineEstimate } from '#lib/server/services/routine.service.js';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'routine id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, updateEstimateSchema, 'Invalid estimated minutes');
	if (!body.ok) return body.response;

	const res = await updateRoutineEstimate(auth.data.id, id.data, body.data.estimatedMinutes);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true, estimatedMinutes: body.data.estimatedMinutes });
};
