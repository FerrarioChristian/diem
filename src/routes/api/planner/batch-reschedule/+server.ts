import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { timeHmSchema } from '#lib/schemas/common.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { batchReschedulePlannerItems } from '#lib/server/services/planner.service.js';

const schema = z.object({
	updates: z
		.array(
			z.object({
				kind: z.enum(['TODO', 'PLAN', 'ROUTINE']),
				id: z.string().uuid(),
				time: timeHmSchema.nullable()
			})
		)
		.min(1)
		.max(200)
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, schema, 'Invalid batch reschedule payload');
	if (!body.ok) return body.response;

	const updatedCount = await batchReschedulePlannerItems(auth.data.id, body.data.updates);

	return json({ ok: true, updatedCount });
};
