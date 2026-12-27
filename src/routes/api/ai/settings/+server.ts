import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiSettingsPatchSchema } from '#lib/schemas/ai.js';
import { MissingEncryptionKeyError } from '#lib/server/crypto/secrets.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import {
	getUserAiSettingsView,
	updateUserAiSettings
} from '#lib/server/services/ai-settings.service.js';

export const GET: RequestHandler = async ({ locals }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;
	const view = await getUserAiSettingsView(auth.data.id);
	return json(view);
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, aiSettingsPatchSchema);
	if (!body.ok) return body.response;

	try {
		const updated = await updateUserAiSettings(auth.data.id, body.data);
		return json(updated);
	} catch (err) {
		if (err instanceof MissingEncryptionKeyError) {
			return json({ error: err.message }, { status: 500 });
		}
		console.error('[api/ai/settings] Failed to save settings:', err);
		return json({ error: 'Failed to save AI settings' }, { status: 500 });
	}
};
