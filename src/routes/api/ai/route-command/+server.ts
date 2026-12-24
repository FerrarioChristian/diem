import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiRouteCommandRequestSchema } from '#lib/schemas/ai.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import { routeNaturalCommand } from '#lib/server/services/intent-router.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, aiRouteCommandRequestSchema);
	if (!body.ok) return body.response;

	const savedSettings = await getDecryptedUserAiSettings(auth.data.id);
	const result = await routeNaturalCommand(auth.data, body.data.prompt, savedSettings);
	return json(result);
};
