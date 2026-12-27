import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { togglePlanItem } from '#lib/server/services/calendar.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'plan item id');
	if (!id.ok) return id.response;

	const res = await togglePlanItem(auth.data.id, id.data);
	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true, completed: res.completed });
};
