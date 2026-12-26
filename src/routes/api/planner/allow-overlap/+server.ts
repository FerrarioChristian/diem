import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { setPlannerItemAllowOverlap } from '#lib/server/services/planner.service.js';

const schema = z.object({
	kind: z.enum(['TODO', 'PLAN', 'ROUTINE']),
	id: z.string().uuid(),
	allowOverlap: z.boolean()
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, schema, 'Invalid allow-overlap payload');
	if (!body.ok) return body.response;

	await setPlannerItemAllowOverlap({
		userId: auth.data.id,
		...body.data
	});

	return json({ ok: true });
};
