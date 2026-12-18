import { GoogleGenAI } from '@google/genai';
import type { DecisionQuestionTrace } from '../../types.js';
import {
	computeTopMargin,
	type DecisionProvider,
	type DecisionQuestionDef,
	type DecisionRequest,
	type DecisionResponse
} from '../provider.js';

export interface GeminiDecisionProviderOptions {
	apiKey: string;
	model: string;
}

type SdkQuestion =
	| {
			type: 'choice';
			instructions: string;
			criteria: Record<string, string>;
	  }
	| {
			type: 'noul';
			instructions: string;
			criteria?: {
				true_description?: string;
				false_description?: string;
			};
	  }
	| {
			type: 'score';
			instructions: string;
			criteria: string[];
	  };

function toSdkQuestions(
	questions: Record<string, DecisionQuestionDef>
): Record<string, SdkQuestion> {
	const mapped: Record<string, SdkQuestion> = {};
	for (const [key, q] of Object.entries(questions)) {
		if (q.type === 'choice') {
			mapped[key] = {
				type: 'choice',
				instructions: q.instructions,
				criteria: q.criteria
			};
		} else if (q.type === 'noul') {
			mapped[key] = {
				type: 'noul',
				instructions: q.instructions,
				...(q.criteria
					? {
							criteria: {
								...(q.criteria.trueDescription
									? { true_description: q.criteria.trueDescription }
									: {}),
								...(q.criteria.falseDescription
									? { false_description: q.criteria.falseDescription }
									: {})
							}
						}
					: {})
			};
		} else {
			mapped[key] = {
				type: 'score',
				instructions: q.instructions,
				criteria: q.criteria
			};
		}
	}
	return mapped;
}

function roundProb(val: number): number {
	return Number(val.toFixed(4));
}

function normalizeAnswer(
	id: string,
	raw: Record<string, unknown>,
	questionDef: DecisionQuestionDef
): DecisionQuestionTrace {
	const type = raw.type;

	if (type === 'choice') {
		const rawProbs =
			raw.probabilities && typeof raw.probabilities === 'object'
				? (raw.probabilities as Record<string, number>)
				: {};
		const scores: Record<string, number> = {};
		for (const [k, v] of Object.entries(rawProbs)) {
			scores[k] = roundProb(Number(v));
		}
		return {
			id,
			type: 'choice',
			selected: String(raw.choice ?? ''),
			confidence: roundProb(Number(raw.confidence ?? 0)),
			margin: computeTopMargin(scores),
			scores
		};
	}

	if (type === 'noul') {
		const pTrue = roundProb(Number(raw.noul ?? 0));
		const pFalse = roundProb(1 - pTrue);
		const scores = { true: pTrue, false: pFalse };
		return {
			id,
			type: 'noul',
			selected: pTrue >= 0.5 ? 'true' : 'false',
			confidence: roundProb(Number(raw.confidence ?? Math.max(pTrue, pFalse))),
			margin: computeTopMargin(scores),
			scores,
			numericValue: pTrue
		};
	}

	// Score question (0-based discrete rubric levels)
	const rawProbs =
		raw.probabilities && typeof raw.probabilities === 'object'
			? (raw.probabilities as Record<string, number>)
			: {};
	const levelLabels = questionDef.type === 'score' ? questionDef.levelLabels : undefined;
	const scores: Record<string, number> = {};
	let bestLabel = '0';
	let bestProb = -1;

	for (const [idxStr, probVal] of Object.entries(rawProbs)) {
		const idx = Number(idxStr);
		const label = levelLabels?.[idx] ?? idxStr;
		const prob = roundProb(Number(probVal));
		scores[label] = prob;
		if (prob > bestProb) {
			bestProb = prob;
			bestLabel = label;
		}
	}

	return {
		id,
		type: 'score',
		selected: bestLabel,
		confidence: roundProb(Number(raw.confidence ?? Math.max(0, bestProb))),
		margin: computeTopMargin(scores),
		scores,
		numericValue: roundProb(Number(raw.score ?? 0))
	};
}

function extractInputTokens(usage: unknown): number {
	if (!usage || typeof usage !== 'object') return 0;
	const rec = usage as Record<string, unknown>;
	const candidate = rec.total_input_tokens ?? rec.input_tokens ?? rec.total_tokens ?? 0;
	return typeof candidate === 'number' ? candidate : 0;
}

export class GeminiDecisionProvider implements DecisionProvider {
	readonly id = 'gemini-decisions';
	readonly model: string;
	private readonly client: GoogleGenAI;

	constructor(options: GeminiDecisionProviderOptions) {
		if (!options.apiKey) {
			throw new Error(
				'Missing GEMINI_API_KEY in eval/.env.eval. Add your Google AI Studio key to run decision-model evals.'
			);
		}
		this.model = options.model;
		this.client = new GoogleGenAI({
			apiKey: options.apiKey,
			httpOptions: { apiVersion: 'v1beta' }
		});
	}

	async evaluate(request: DecisionRequest): Promise<DecisionResponse> {
		const startedAt = performance.now();
		const response = await this.client.decisions.create({
			model: this.model,
			input: request.input,
			questions: toSdkQuestions(request.questions)
		});
		const latencyMs = Math.round(performance.now() - startedAt);

		const answers: Record<string, DecisionQuestionTrace> = {};
		const rawAnswers = response.answers ?? {};
		for (const [key, def] of Object.entries(request.questions)) {
			const raw = rawAnswers[key];
			if (raw && typeof raw === 'object') {
				answers[key] = normalizeAnswer(key, raw as Record<string, unknown>, def);
			}
		}

		return {
			providerId: this.id,
			model: this.model,
			latencyMs,
			inputTokens: extractInputTokens(response.usage),
			answers
		};
	}
}
