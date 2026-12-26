import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { toggleActivityFavorite } from '#lib/server/services/activity.service.js';

export const POST: RequestHandler = async ({ locals, params }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'activity id');
	if (!id.ok) return id.response;

	const res = await toggleActivityFavorite(auth.data.id, id.data);
	if (!res.ok) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json({ ok: true, isFavorite: res.isFavorite });
};
