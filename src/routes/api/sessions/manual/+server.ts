import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { addManualSession } from '#lib/server/services/session.service.js';

const manualSessionSchema = z.object({
	activityId: z.string().uuid(),
	startAt: z.string().datetime(),
	endAt: z.string().datetime(),
	notes: z.string().max(500).optional().nullable()
});

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, manualSessionSchema, 'Invalid session payload');
	if (!body.ok) return body.response;

	const result = await addManualSession(auth.data.id, {
		activityId: body.data.activityId,
		startAt: new Date(body.data.startAt),
		endAt: new Date(body.data.endAt),
		notes: body.data.notes
	});

	if (!result.ok) {
		return json({ error: result.error }, { status: result.error === 'NOT_FOUND' ? 404 : 400 });
	}

	return json({ ok: true, sessionId: result.sessionId }, { status: 201 });
};
