import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiRouteCommandRequestSchema } from '#lib/schemas/ai.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';
import { routeNaturalCommand } from '#lib/server/services/intent-router.service.js';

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

	const parsed = aiRouteCommandRequestSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' },
			{ status: 400 }
		);
	}

	const savedSettings = await getDecryptedUserAiSettings(locals.user.id);
	const result = await routeNaturalCommand(locals.user, parsed.data.prompt, savedSettings);
	return json(result);
};
