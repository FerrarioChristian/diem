import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiDecisionHealthRequestSchema } from '#lib/schemas/ai.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import { checkDecisionProviderHealth } from '#lib/server/services/form-assist.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let body: unknown = {};
	try {
		const text = await request.text();
		if (text.trim()) body = JSON.parse(text);
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = aiDecisionHealthRequestSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' },
			{ status: 400 }
		);
	}

	const savedSettings = await getDecryptedUserAiSettings(locals.user.id);
	const health = await checkDecisionProviderHealth(savedSettings, parsed.data.override);
	return json(health);
};
