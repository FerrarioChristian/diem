import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { startSessionApiSchema } from '#lib/schemas/todo.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import {
	startActivitySession,
	startPlanItemSession
} from '#lib/server/services/session.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, startSessionApiSchema);
	if (!body.ok) return body.response;

	const result = body.data.activityId
		? await startActivitySession(auth.data.id, body.data.activityId, {
				todoId: body.data.todoId ?? null,
				newTodoTitle: body.data.newTodoTitle ?? null,
				stopActivityIds: body.data.stopActivityIds,
				pomodoroMinutes: body.data.pomodoroMinutes ?? null
			})
		: await startPlanItemSession(auth.data.id, body.data.planItemId!, {
				stopActivityIds: body.data.stopActivityIds,
				pomodoroMinutes: body.data.pomodoroMinutes ?? null
			});

	if (!result.ok) {
		return json({ error: result.error }, { status: result.error === 'NOT_FOUND' ? 404 : 409 });
	}

	return json({ ok: true, sessionId: result.sessionId, todoId: result.todoId });
};
