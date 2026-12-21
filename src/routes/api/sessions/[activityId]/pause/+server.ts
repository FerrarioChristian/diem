import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { pauseSessionTimer, resumeSessionTimer } from '#lib/server/services/session.service.js';

const pauseActionSchema = z.object({
	action: z.enum(['pause', 'resume'])
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.activityId)) {
		return json({ error: 'Invalid target id' }, { status: 400 });
	}

	const raw = await request.json().catch(() => null);
	const parsed = pauseActionSchema.safeParse(raw);
	if (!parsed.success) {
		return json({ error: 'Invalid timer action' }, { status: 400 });
	}

	const result =
		parsed.data.action === 'pause'
			? await pauseSessionTimer(locals.user.id, params.activityId)
			: await resumeSessionTimer(locals.user.id, params.activityId);

	if (!result.ok) {
		return json({ error: 'No active timer found' }, { status: 404 });
	}

	return json({ ok: true, action: parsed.data.action });
};
