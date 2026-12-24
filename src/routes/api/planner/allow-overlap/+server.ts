import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { setPlannerItemAllowOverlap } from '#lib/server/services/planner.service.js';

const schema = z.object({
	kind: z.enum(['TODO', 'PLAN', 'ROUTINE']),
	id: z.string().uuid(),
	allowOverlap: z.boolean()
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
		return json({ error: 'Invalid allow-overlap payload' }, { status: 400 });
	}

	await setPlannerItemAllowOverlap({
		userId: locals.user.id,
		...parsed.data
	});

	return json({ ok: true });
};
