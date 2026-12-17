import type { DecisionQuestionTrace } from '../types.js';
import { GeminiDecisionProvider } from './providers/gemini.js';

export interface ChoiceQuestionDef {
	type: 'choice';
	instructions: string;
	/** Map of optionId -> description/criteria (2..255 options) */
	criteria: Record<string, string>;
}

export interface NoulQuestionDef {
	type: 'noul';
	instructions: string;
	criteria?: {
		trueDescription?: string;
		falseDescription?: string;
	};
}

export interface ScoreQuestionDef {
	type: 'score';
	instructions: string;
	/** Ordered 0-based rubric levels (2..255 entries) */
	criteria: string[];
	/** Optional display labels mapped to each 0-based index (e.g. ['LOW', 'MEDIUM', 'HIGH']) */
	levelLabels?: string[];
}

export type DecisionQuestionDef = ChoiceQuestionDef | NoulQuestionDef | ScoreQuestionDef;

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
 * Provider-agnostic port for evaluating structured decision questions.
 * Adding a new provider (e.g. local classifier or another vendor API) only requires
 * implementing this interface and registering it in `createDecisionProvider`.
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
			return new GeminiDecisionProvider({
				apiKey: config.apiKey,
				model: config.model
			});
	}
}

export function computeTopMargin(scores: Record<string, number>): number {
	const sorted = Object.values(scores).sort((a, b) => b - a);
	if (sorted.length < 2) return sorted[0] ?? 0;
	return Number(Math.max(0, sorted[0] - sorted[1]).toFixed(4));
}
