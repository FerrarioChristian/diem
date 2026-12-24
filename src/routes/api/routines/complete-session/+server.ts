import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { batchSessionCompletionSchema } from '#lib/schemas/routine.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { completeBatchRoutineSession } from '#lib/server/services/routine.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	const body = await request.json().catch(() => null);
	const parsed = batchSessionCompletionSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid session batch payload' }, { status: 400 });
	}

	const { activeDateStr } = resolveActiveDay(
		new Date(),
		locals.user.timezone,
		locals.user.wakeTime,
		locals.user.bedTime
	);

	const { completedCount } = await completeBatchRoutineSession(
		locals.user.id,
		locals.user.timezone,
		parsed.data.items,
		activeDateStr
	);

	return json({ ok: true, count: completedCount });
};
