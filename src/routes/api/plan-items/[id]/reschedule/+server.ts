import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { calendarDateSchema, isValidUuid, timeHmSchema } from '#lib/schemas/common.js';
import { reschedulePlanItem } from '#lib/server/services/calendar.service.js';

const schema = z.object({
	date: calendarDateSchema.optional(),
	startTime: timeHmSchema.nullable().optional(),
	plannedMinutes: z.number().int().min(1).max(720).nullable().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid plan item id' }, { status: 400 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400 });
	}

	const parsed = schema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid schedule payload' }, { status: 400 });
	}

	const res = await reschedulePlanItem(locals.user.id, params.id, parsed.data);
	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true });
};
