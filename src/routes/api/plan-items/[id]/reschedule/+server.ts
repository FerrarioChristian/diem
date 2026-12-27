import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { calendarDateSchema, timeHmSchema } from '#lib/schemas/common.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { reschedulePlanItem } from '#lib/server/services/calendar.service.js';

const schema = z.object({
	date: calendarDateSchema.optional(),
	startTime: timeHmSchema.nullable().optional(),
	plannedMinutes: z.number().int().min(1).max(720).nullable().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'plan item id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, schema, 'Invalid schedule payload');
	if (!body.ok) return body.response;

	const res = await reschedulePlanItem(auth.data.id, id.data, body.data);
	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true });
};
