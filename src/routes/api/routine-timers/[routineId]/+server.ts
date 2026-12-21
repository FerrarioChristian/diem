import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { isValidUuid, uuidSchema } from '#lib/schemas/common.js';
import {
	mutateRoutineTimer,
	type RoutineTimerCommand
} from '#lib/server/services/routine-timer.service.js';

const routineTimerCommandSchema: z.ZodType<RoutineTimerCommand> = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('start'),
		mode: z.enum(['stopwatch', 'countdown']),
		checkedItemIds: z.array(uuidSchema).max(100).optional()
	}),
	z.object({ action: z.literal('pause') }),
	z.object({ action: z.literal('resume') }),
	z.object({ action: z.literal('reset') }),
	z.object({ action: z.literal('set_mode'), mode: z.enum(['stopwatch', 'countdown']) }),
	z.object({ action: z.literal('extend'), extraMinutes: z.number().int().min(1).max(120) }),
	z.object({
		action: z.literal('toggle_step'),
		stepId: uuidSchema,
		checked: z.boolean()
	}),
	z.object({ action: z.literal('discard') })
]);

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.routineId)) {
		return json({ error: 'Invalid routine id' }, { status: 400 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = routineTimerCommandSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
	}

	const result = await mutateRoutineTimer(locals.user.id, params.routineId, parsed.data);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true });
};
