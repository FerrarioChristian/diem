import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { updateEstimateSchema } from '#lib/schemas/routine.js';
import { updateRoutineEstimate } from '#lib/server/services/routine.service.js';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid routine id' }, { status: 400 });
	}

	const body = await request.json().catch(() => null);
	const parsed = updateEstimateSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid estimated minutes' }, { status: 400 });
	}

	const res = await updateRoutineEstimate(locals.user.id, params.id, parsed.data.estimatedMinutes);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true, estimatedMinutes: parsed.data.estimatedMinutes });
};
