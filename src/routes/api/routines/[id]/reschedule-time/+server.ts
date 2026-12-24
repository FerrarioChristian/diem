import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { timeHmSchema } from '#lib/schemas/common.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { updateRoutinePreferredTime } from '#lib/server/services/routine.service.js';

const schema = z.object({
	preferredTime: timeHmSchema.nullable()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'routine id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, schema, 'Invalid time format');
	if (!body.ok) return body.response;

	const res = await updateRoutinePreferredTime(auth.data.id, id.data, body.data.preferredTime);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true });
};
