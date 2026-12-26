import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiDecisionHealthRequestSchema } from '#lib/schemas/ai.js';
import { parseOptionalJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import { checkDecisionProviderHealth } from '#lib/server/services/form-assist.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseOptionalJsonBody(request, aiDecisionHealthRequestSchema, {});
	if (!body.ok) return body.response;

	const savedSettings = await getDecryptedUserAiSettings(auth.data.id);
	const health = await checkDecisionProviderHealth(savedSettings, body.data.override);
	return json(health);
};
