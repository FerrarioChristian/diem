import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { updateActivityEstimate } from '#lib/server/services/activity.service.js';

const updateActivityEstimateSchema = z.object({
	defaultEstimatedMinutes: z.number().int().min(1).max(720)
});

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'activity id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, updateActivityEstimateSchema);
	if (!body.ok) return body.response;

	const res = await updateActivityEstimate(
		auth.data.id,
		id.data,
		body.data.defaultEstimatedMinutes
	);
	if (!res.ok) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json({ ok: true });
};
