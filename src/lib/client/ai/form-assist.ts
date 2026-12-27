import type { FormAssistTarget } from '#lib/domain/ai/form-assist.js';
import type { AiSuggestFieldsResponse } from '#lib/schemas/ai.js';

export interface FormAssistRequestInput {
	target?: FormAssistTarget;
	title: string;
	description?: string;
}

export async function requestFormFieldSuggestions(
	input: FormAssistRequestInput
): Promise<AiSuggestFieldsResponse> {
	const response = await fetch('/api/ai/suggest-fields', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input)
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
