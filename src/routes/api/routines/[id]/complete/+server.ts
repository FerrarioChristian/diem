import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { completeRoutine } from '#lib/server/services/routine.service.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';

const completeRoutineApiSchema = z.object({
	actualDurationSeconds: z.number().int().positive().max(86400).nullable().optional(),
	notes: z.string().max(1000).nullable().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = locals.user;
	if (!user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid routine id' }, { status: 400 });
	}

	let parsedBody: z.infer<typeof completeRoutineApiSchema> = {};
	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.includes('application/json')) {
		let raw: unknown;
		try {
			raw = await request.json();
		} catch {
			return json({ error: 'Invalid JSON body' }, { status: 400 });
		}
		const parsed = completeRoutineApiSchema.safeParse(raw);
		if (!parsed.success) {
			return json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
		}
		parsedBody = parsed.data;
	}

	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);
	const res = await completeRoutine(user.id, user.timezone, {
		routineId: params.id,
		activeDateStr,
		actualDurationSeconds: parsedBody.actualDurationSeconds ?? null,
		notes: parsedBody.notes ?? null
	});

	if (!res.ok) {
		return json({ error: res.error }, { status: 404 });
	}

	return json({ ok: true, completionId: res.completionId });
};
