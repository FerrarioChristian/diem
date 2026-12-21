import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { togglePlanItem } from '#lib/server/services/calendar.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid plan item id' }, { status: 400 });
	}

	const res = await togglePlanItem(locals.user.id, params.id);
	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true, completed: res.completed });
};
