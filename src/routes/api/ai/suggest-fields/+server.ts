import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiSuggestFieldsRequestSchema } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import {
	DecisionProviderNotConfiguredError,
	suggestFormFields
} from '#lib/server/services/form-assist.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = aiSuggestFieldsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' },
			{ status: 400 }
		);
	}

	try {
		const savedSettings = await getDecryptedUserAiSettings(locals.user.id);
		const result = await suggestFormFields(locals.user.id, parsed.data, savedSettings);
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
