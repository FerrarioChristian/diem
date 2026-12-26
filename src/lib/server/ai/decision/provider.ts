import type { DecisionQuestion, DecisionQuestionAnswer } from '#lib/domain/ai/decision-types.js';
import { GeminiDecisionAdapter } from './gemini.adapter.js';

export interface DecisionRequest {
	input: string;
	questions: Record<string, DecisionQuestion>;
}

export interface DecisionResponse {
	providerId: string;
	model: string;
	latencyMs: number;
	inputTokens?: number;
	answers: Record<string, DecisionQuestionAnswer>;
}

/**
 * Provider-agnostic Port for structured Decision Models (System 1).
 * Application services depend only on this interface — never on vendor SDKs.
 */
export interface DecisionProvider {
	readonly id: string;
	readonly model: string;
	evaluate(request: DecisionRequest): Promise<DecisionResponse>;
}

export type DecisionProviderConfig = {
	kind: 'gemini';
	apiKey: string;
	model: string;
};

export function createDecisionProvider(config: DecisionProviderConfig): DecisionProvider {
	switch (config.kind) {
		case 'gemini':
			return new GeminiDecisionAdapter({
				apiKey: config.apiKey,
				model: config.model
			});
	}
}
