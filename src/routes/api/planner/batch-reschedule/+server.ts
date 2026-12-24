import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { batchReschedulePlannerItems } from '#lib/server/services/planner.service.js';

const timeSchema = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
	.nullable();

const schema = z.object({
	updates: z
		.array(
			z.object({
				kind: z.enum(['TODO', 'PLAN', 'ROUTINE']),
				id: z.string().uuid(),
				time: timeSchema
			})
		)
		.min(1)
		.max(200)
});

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400 });
	}

	const parsed = schema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid batch reschedule payload' }, { status: 400 });
	}

	const updatedCount = await batchReschedulePlannerItems(locals.user.id, parsed.data.updates);

	return json({ ok: true, updatedCount });
};
