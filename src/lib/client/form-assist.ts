import type { FormAssistTarget } from '#lib/domain/form-assist.js';
import type { AiSuggestFieldsResponse } from '#lib/schemas/ai.js';
import { aiAssistant } from '#lib/stores/ai-assistant.svelte.js';

export interface FormAssistRequestInput {
	target?: FormAssistTarget;
	title: string;
	description?: string;
}

export async function requestFormFieldSuggestions(
	input: FormAssistRequestInput
): Promise<AiSuggestFieldsResponse> {
	const config = aiAssistant.getDecisionRequestConfig();
	const response = await fetch('/api/ai/suggest-fields', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			...input,
			...(config ? { config } : {})
		})
	});

	const payload = (await response.json().catch(() => null)) as
		(AiSuggestFieldsResponse & { error?: undefined }) | { error?: string } | null;

	if (!response.ok) {
		throw new Error(payload?.error || `HTTP ${response.status}`);
	}

	if (!payload || !('status' in payload)) {
		throw new Error('Unexpected response from Form Assist endpoint');
	}

	return payload;
}
