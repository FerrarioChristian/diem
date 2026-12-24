import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { batchSessionCompletionSchema } from '#lib/schemas/routine.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { completeBatchRoutineSession } from '#lib/server/services/routine.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;
	const user = auth.data;

	const body = await parseJsonBody(
		request,
		batchSessionCompletionSchema,
		'Invalid session batch payload'
	);
	if (!body.ok) return body.response;

	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);

	const { completedCount } = await completeBatchRoutineSession(
		user.id,
		user.timezone,
		body.data.items,
		activeDateStr
	);

	return json({ ok: true, count: completedCount });
};
