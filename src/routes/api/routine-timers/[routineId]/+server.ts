import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { uuidSchema } from '#lib/schemas/common.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import {
	mutateRoutineTimer,
	type RoutineTimerCommand
} from '#lib/server/services/routine-timer.service.js';

const routineTimerCommandSchema: z.ZodType<RoutineTimerCommand> = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('start'),
		mode: z.enum(['stopwatch', 'countdown']),
		targetMinutes: z.number().int().min(1).max(240).optional(),
		checkedItemIds: z.array(uuidSchema).max(100).optional()
	}),
	z.object({ action: z.literal('pause') }),
	z.object({ action: z.literal('resume') }),
	z.object({ action: z.literal('reset') }),
	z.object({
		action: z.literal('set_mode'),
		mode: z.enum(['stopwatch', 'countdown']),
		targetMinutes: z.number().int().min(1).max(240).optional(),
		resetFromNow: z.boolean().optional()
	}),
	z.object({ action: z.literal('extend'), extraMinutes: z.number().int().min(1).max(120) }),
	z.object({
		action: z.literal('toggle_step'),
		stepId: uuidSchema,
		checked: z.boolean()
	}),
	z.object({ action: z.literal('discard') })
]);

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const routineId = requireUuidParam(params.routineId, 'routine id');
	if (!routineId.ok) return routineId.response;

	const body = await parseJsonBody(request, routineTimerCommandSchema);
	if (!body.ok) return body.response;

	const result = await mutateRoutineTimer(auth.data.id, routineId.data, body.data);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true });
};
