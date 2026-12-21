import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { stopSessionWrapUpSchema } from '#lib/schemas/todo.js';
import { stopActivitySession } from '#lib/server/services/session.service.js';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.activityId)) {
		return json({ error: 'Invalid target id' }, { status: 400 });
	}

	let wrapUpOpts:
		| {
				notes?: string | null;
				markTodoDone?: boolean;
				completedTodoIds?: string[];
				markPlanItemDone?: boolean;
				nextTodoTitle?: string | null;
				nextTodoPlannedDate?: string | null;
				nextTodoEstimatedMinutes?: number | null;
		  }
		| undefined;

	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.includes('application/json')) {
		try {
			const body = await request.json();
			const parsed = stopSessionWrapUpSchema.safeParse(body);
			if (!parsed.success) {
				return json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
			}
			wrapUpOpts = parsed.data;
		} catch {
			// Empty JSON body -> simple stop
		}
	}

	const result = await stopActivitySession(locals.user.id, params.activityId, wrapUpOpts);
	if (!result.ok) {
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true, sessionId: result.sessionId });
};
