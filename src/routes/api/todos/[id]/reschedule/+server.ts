import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { calendarDateSchema, isValidUuid, timeHmSchema } from '#lib/schemas/common.js';
import { updateTodoSchedule } from '#lib/server/services/todo.service.js';

const schema = z.object({
	plannedDate: calendarDateSchema.nullable().optional(),
	preferredTime: timeHmSchema.nullable().optional(),
	estimatedMinutes: z.number().int().min(1).max(720).nullable().optional(),
	timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid todo id' }, { status: 400 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400 });
	}

	const parsed = schema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid schedule data' }, { status: 400 });
	}

	const res = await updateTodoSchedule(locals.user.id, params.id, parsed.data);
	if (!res.ok) {
		return json({ error: 'Todo not found' }, { status: 404 });
	}

	return json({ ok: true });
};
