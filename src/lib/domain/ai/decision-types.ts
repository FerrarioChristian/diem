/**
 * Provider-agnostic pure domain types for System 1 Decision Models.
 * Shared across all Decision Model use cases (Form Assist, Intent Router, etc.)
 * and consumed by `src/lib/server/ai/decision/` adapters without coupling to any feature.
 */

export interface DecisionChoiceQuestion {
	type: 'choice';
	instructions: string;
	criteria: Record<string, string>;
}

export interface DecisionNoulQuestion {
	type: 'noul';
	instructions: string;
	criteria?: {
		trueDescription?: string;
		falseDescription?: string;
	};
}

export interface DecisionScoreQuestion {
	type: 'score';
	instructions: string;
	criteria: string[];
	levelLabels?: string[];
}

export type DecisionQuestion =
	DecisionChoiceQuestion | DecisionNoulQuestion | DecisionScoreQuestion;

export interface DecisionQuestionAnswer {
	id: string;
	type: 'choice' | 'noul' | 'score';
	selected: string;
	confidence: number;
	numericValue?: number;
	/** Full calibrated probability distribution across all options (option key -> [0..1]). */
	scores?: Record<string, number>;
}

export interface DecisionQuestionSpec {
	input: string;
	questions: Record<string, DecisionQuestion>;
}
