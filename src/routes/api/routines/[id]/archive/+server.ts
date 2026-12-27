import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { setRoutineArchived } from '#lib/server/services/routine.service.js';

const archiveRoutineSchema = z.object({
	archived: z.boolean()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'routine id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, archiveRoutineSchema);
	if (!body.ok) return body.response;

	const res = await setRoutineArchived(auth.data.id, id.data, body.data.archived);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true, archived: body.data.archived });
};
