import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isValidUuid } from '#lib/schemas/common.js';
import { toggleActivityFavorite } from '#lib/server/services/activity.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	if (!isValidUuid(params.id)) {
		return json({ error: 'Invalid activity id' }, { status: 400 });
	}

	const res = await toggleActivityFavorite(locals.user.id, params.id);
	if (!res.ok) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json({ ok: true, isFavorite: res.isFavorite });
};
