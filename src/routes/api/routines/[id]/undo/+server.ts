import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { undoLastRoutineCompletion } from '#lib/server/services/routine.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid routine id' }, { status: 400 });
	}

	const res = await undoLastRoutineCompletion(locals.user.id, params.id);
	if (!res.ok) {
		return json({ error: res.error }, { status: 400 });
	}

	return json({ ok: true });
};
