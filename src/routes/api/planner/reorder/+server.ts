import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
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
		return json({ error: 'Invalid reorder payload' }, { status: 400 });
	}

	await reorderPlannerItems(locals.user.id, parsed.data.items);

	return json({ ok: true });
};
