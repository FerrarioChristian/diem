import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { isValidUuid, timeHmSchema } from '#lib/schemas/common.js';
import { updateRoutinePreferredTime } from '#lib/server/services/routine.service.js';

const schema = z.object({
	preferredTime: timeHmSchema.nullable()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid routine id' }, { status: 400 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400 });
	}

	const parsed = schema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid time format' }, { status: 400 });
	}

	const res = await updateRoutinePreferredTime(
		locals.user.id,
		params.id,
		parsed.data.preferredTime
	);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true });
};
