import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parsePaginationParams, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import {
	DEFAULT_ACTIVITY_SESSIONS_PAGE_SIZE,
	listActivitySessionsPage
} from '#lib/server/services/activity.service.js';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const userRes = requireApiUser(locals);
	if (!userRes.ok) return userRes.response;

	const idRes = requireUuidParam(params.id, 'activity id');
	if (!idRes.ok) return idRes.response;

	const { limit, offset } = parsePaginationParams(url, {
		defaultLimit: DEFAULT_ACTIVITY_SESSIONS_PAGE_SIZE
	});

	const page = await listActivitySessionsPage(userRes.data.id, idRes.data, { limit, offset });
	if (!page) {
		return json({ error: 'Activity not found' }, { status: 404 });
	}

	return json(page);
};
