import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiSuggestFieldsRequestSchema } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import {
	DecisionProviderNotConfiguredError,
	suggestFormFields
} from '#lib/server/services/form-assist.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, aiSuggestFieldsRequestSchema);
	if (!body.ok) return body.response;

	try {
		const savedSettings = await getDecryptedUserAiSettings(auth.data.id);
		const result = await suggestFormFields(auth.data.id, body.data, savedSettings);
		return json(result);
	} catch (err) {
		if (err instanceof DecisionProviderNotConfiguredError) {
			return json({ error: err.message }, { status: 503 });
		}
		return json(
			{ error: sanitizeUpstreamError(err, 'Decision model request failed') },
			{ status: 502 }
		);
	}
};
