import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { scheduleSettingsSchema } from '#lib/schemas/sleep.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { updateUserSchedule } from '#lib/server/services/sleep.service.js';

export const PATCH: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, scheduleSettingsSchema);
	if (!body.ok) return body.response;

	await updateUserSchedule(auth.data.id, body.data);
	return json({ ok: true });
};
