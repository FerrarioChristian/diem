import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { calendarDateSchema, timeHmSchema } from '#lib/schemas/common.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { updateTodoSchedule } from '#lib/server/services/todo.service.js';

const schema = z.object({
	plannedDate: calendarDateSchema.nullable().optional(),
	preferredTime: timeHmSchema.nullable().optional(),
	estimatedMinutes: z.number().int().min(1).max(720).nullable().optional(),
	timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'todo id');
	if (!id.ok) return id.response;

	const body = await parseJsonBody(request, schema, 'Invalid schedule data');
	if (!body.ok) return body.response;

	const res = await updateTodoSchedule(auth.data.id, id.data, body.data);
	if (!res.ok) {
		return json({ error: 'Todo not found' }, { status: 404 });
	}

	return json({ ok: true });
};
