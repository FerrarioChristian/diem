import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { setActivityArchived } from '#lib/server/services/activity.service.js';

const archiveActivitySchema = z.object({
	archived: z.boolean()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'activity id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, archiveActivitySchema);
	if (!body.ok) return body.response;

	const res = await setActivityArchived(auth.data.id, id.data, body.data.archived);
	if (!res.ok) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json({ ok: true, archived: body.data.archived });
};
