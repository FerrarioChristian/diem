import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { changePasswordSchema } from '#lib/schemas/auth.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { changeUserPassword } from '#lib/server/services/auth.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, changePasswordSchema);
	if (!body.ok) return body.response;

	const result = await changeUserPassword(auth.data.id, {
		currentPassword: body.data.currentPassword,
		newPassword: body.data.newPassword,
		currentSessionId: locals.sessionId ?? null
	});

	if (!result.ok) {
		if (result.error === 'INVALID_CURRENT_PASSWORD') {
			return json({ error: result.error }, { status: 403 });
		}
		return json({ error: result.error }, { status: 404 });
	}

	return json({ ok: true });
};
