import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { reorderPlannerItems } from '#lib/server/services/planner.service.js';

const schema = z.object({
	items: z
		.array(
			z.object({
				kind: z.enum(['TODO', 'PLAN']),
				id: z.string().uuid()
			})
		)
		.min(1)
		.max(200)
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, schema, 'Invalid reorder payload');
	if (!body.ok) return body.response;

	await reorderPlannerItems(auth.data.id, body.data.items);

	return json({ ok: true });
};
