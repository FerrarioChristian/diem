import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { optionalCalendarDateSchema } from '#lib/schemas/common.js';
import { parseOptionalJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { pullRoutineToDate } from '#lib/server/services/routine.service.js';

const pullRoutineApiSchema = z.object({
	targetDate: optionalCalendarDateSchema
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;
	const user = auth.data;

	const id = requireUuidParam(params.id, 'routine id');
	if (!id.ok) return id.response;

	const body = await parseOptionalJsonBody(request, pullRoutineApiSchema, {});
	if (!body.ok) return body.response;

	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);
	const targetDate = body.data.targetDate || activeDateStr;

	const res = await pullRoutineToDate(user.id, id.data, targetDate);
	if (!res.ok) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json({ ok: true, targetDate });
};
