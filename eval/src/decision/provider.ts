import type {
	DecisionChoiceQuestion,
	DecisionNoulQuestion,
	DecisionQuestion,
	DecisionScoreQuestion
} from '../../../src/lib/domain/ai/decision-types.js';
import {
	createDecisionProvider as createProdDecisionProvider,
	type DecisionProviderConfig as ProdDecisionProviderConfig
} from '../../../src/lib/server/ai/decision/provider.js';
import type { DecisionQuestionTrace } from '../types.js';

export type ChoiceQuestionDef = DecisionChoiceQuestion;
export type NoulQuestionDef = DecisionNoulQuestion;
export type ScoreQuestionDef = DecisionScoreQuestion;
export type DecisionQuestionDef = DecisionQuestion;

export interface DecisionRequest {
	input: string;
	questions: Record<string, DecisionQuestionDef>;
}

export interface DecisionResponse {
	providerId: string;
	model: string;
	latencyMs: number;
	inputTokens: number;
	answers: Record<string, DecisionQuestionTrace>;
}

/**
 * Eval-layer port wrapping the production `DecisionProvider` (`src/lib/server/ai/decision/`)
 * and enriching each answer with `margin` and `inputTokens` telemetry for benchmark reporting.
 */
export interface DecisionProvider {
	readonly id: string;
	readonly model: string;
	evaluate(request: DecisionRequest): Promise<DecisionResponse>;
}

export type DecisionProviderConfig = ProdDecisionProviderConfig;

export function computeTopMargin(scores: Record<string, number>): number {
	const sorted = Object.values(scores).sort((a, b) => b - a);
	if (sorted.length < 2) return sorted[0] ?? 0;
	return Number(Math.max(0, sorted[0] - sorted[1]).toFixed(4));
}

export function createDecisionProvider(config: DecisionProviderConfig): DecisionProvider {
	if (config.kind === 'gemini' && !config.apiKey) {
		throw new Error(
			'Missing GEMINI_API_KEY in eval/.env.eval. Add your Google AI Studio key to run decision-model evals.'
		);
	}
	const prod = createProdDecisionProvider(config);
	return {
		id: prod.id,
		model: prod.model,
		async evaluate(request: DecisionRequest): Promise<DecisionResponse> {
			const res = await prod.evaluate(request);
			const answers: Record<string, DecisionQuestionTrace> = {};
			for (const [key, ans] of Object.entries(res.answers)) {
				const scores = ans.scores ?? {};
				answers[key] = {
					id: ans.id,
					type: ans.type,
					selected: ans.selected,
					confidence: ans.confidence,
					margin: computeTopMargin(scores),
					scores,
					...(ans.numericValue !== undefined ? { numericValue: ans.numericValue } : {})
				};
			}
			return {
				providerId: res.providerId,
				model: res.model,
				latencyMs: res.latencyMs,
				inputTokens: res.inputTokens ?? 0,
				answers
			};
		}
	};
}
