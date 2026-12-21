import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiSettingsPatchSchema } from '#lib/schemas/ai.js';
import { MissingEncryptionKeyError } from '#lib/server/crypto/secrets.js';
import {
	getUserAiSettingsView,
	updateUserAiSettings
} from '#lib/server/services/ai-settings.service.js';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}
	const view = await getUserAiSettingsView(locals.user.id);
	return json(view);
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON request body' }, { status: 400 });
	}

	const parsed = aiSettingsPatchSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid AI settings payload' },
			{ status: 400 }
		);
	}

	try {
		const updated = await updateUserAiSettings(locals.user.id, parsed.data);
		return json(updated);
	} catch (err) {
		if (err instanceof MissingEncryptionKeyError) {
			return json({ error: err.message }, { status: 500 });
		}
		console.error('[api/ai/settings] Failed to save settings:', err);
		return json({ error: 'Failed to save AI settings' }, { status: 500 });
	}
};
