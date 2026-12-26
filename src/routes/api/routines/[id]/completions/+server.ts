import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parsePaginationParams, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import {
	DEFAULT_ROUTINE_COMPLETIONS_PAGE_SIZE,
	listRoutineCompletionsPage
} from '#lib/server/services/routine.service.js';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const userRes = requireApiUser(locals);
	if (!userRes.ok) return userRes.response;

	const idRes = requireUuidParam(params.id, 'routine id');
	if (!idRes.ok) return idRes.response;

	const { limit, offset } = parsePaginationParams(url, {
		defaultLimit: DEFAULT_ROUTINE_COMPLETIONS_PAGE_SIZE
	});

	const page = await listRoutineCompletionsPage(userRes.data.id, idRes.data, { limit, offset });
	if (!page) {
		return json({ error: 'Routine not found' }, { status: 404 });
	}

	return json(page);
};
