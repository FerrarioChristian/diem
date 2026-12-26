import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { parseOptionalJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { completeRoutine } from '#lib/server/services/routine.service.js';

const completeRoutineApiSchema = z.object({
	actualDurationSeconds: z.number().int().positive().max(86400).nullable().optional(),
	notes: z.string().max(1000).nullable().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;
	const user = auth.data;

	const id = requireUuidParam(params.id, 'routine id');
	if (!id.ok) return id.response;

	const body = await parseOptionalJsonBody(request, completeRoutineApiSchema, {});
	if (!body.ok) return body.response;

	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);
	const res = await completeRoutine(user.id, user.timezone, {
		routineId: id.data,
		activeDateStr,
		actualDurationSeconds: body.data.actualDurationSeconds ?? null,
		notes: body.data.notes ?? null
	});

	if (!res.ok) {
		return json({ error: res.error }, { status: 404 });
	}

	return json({ ok: true, completionId: res.completionId });
};
