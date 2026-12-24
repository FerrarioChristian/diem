import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { sleepLogSchema } from '#lib/schemas/sleep.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { upsertSleepLog } from '#lib/server/services/sleep.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, sleepLogSchema);
	if (!body.ok) return body.response;

	const res = await upsertSleepLog(auth.data.id, auth.data.timezone, body.data);
	return json({ ok: true, id: res.id });
};
