import type {
	IntentEscalationReason,
	IntentRouterAction,
	IntentRouterPolicy
} from '#lib/domain/ai/intent-router.js';
import type { FormAssistTarget } from '#lib/domain/ai/form-assist.js';
import type { FocusLevel } from '#lib/domain/focus.js';

export interface DecisionScoreEntry {
	key: string;
	label?: string;
	probability: number;
}

export interface DecisionAnswerTrace {
	id: string;
	type: 'choice' | 'noul' | 'score';
	selected: string;
	selectedLabel?: string;
	confidence: number;
	numericValue?: number;
	/** Top calibrated probability entries sorted descending. */
	topScores: DecisionScoreEntry[];
}

export interface AiTraceBase {
	/** W3C 32-hex-char (128-bit) distributed trace identifier shared across System 1 -> System 2. */
	traceId: string;
	/** W3C 16-hex-char (64-bit) span identifier for this operation. */
	spanId: string;
	/** Optional parent span identifier when correlated with an upstream operation. */
	parentSpanId?: string;
	/** Wall-clock epoch ms when the operation started (for OTLP waterfall timelines). */
	startedAtMs: number;
	/** Wall-clock epoch ms when the operation ended. */
	endedAtMs: number;
	timestamp: string;
	userId: string;
	model: string;
	latencyMs: number;
}

export interface IntentRouterTraceEvent extends AiTraceBase {
	kind: 'decision.intent_router';
	prompt: string;
	outcome: 'execute' | 'escalate';
	reason?: IntentEscalationReason;
	confidence?: number;
	action?: IntentRouterAction;
	policy: IntentRouterPolicy;
	answers: Record<string, DecisionAnswerTrace>;
	inputContext?: string;
	error?: string;
}

export interface FormAssistTraceEvent extends AiTraceBase {
	kind: 'decision.form_assist';
	target: FormAssistTarget;
	title: string;
	status: 'suggest' | 'abstain' | 'error';
	suggested?: {
		categoryName: string | null;
		focusLevel: FocusLevel | null;
		estimatedMinutes: number | null;
	};
	answers: Record<string, DecisionAnswerTrace>;
	error?: string;
}

export interface LlmChatToolTrace {
	toolCallId: string;
	toolName: string;
	input: Record<string, unknown>;
	isError: boolean;
	summary: string;
	startedAtMs: number;
	endedAtMs: number;
	durationMs: number;
}

export interface LlmChatTraceEvent extends AiTraceBase {
	kind: 'llm.chat';
	baseUrl: string;
	enableThinking: boolean;
	turnCount: number;
	lastUserPrompt: string;
	toolCalls: LlmChatToolTrace[];
	assistantText: string;
	mutated: boolean;
	usage: {
		inputTokens: number;
		outputTokens: number;
	};
	error?: string;
}

export type AiTraceEvent = IntentRouterTraceEvent | FormAssistTraceEvent | LlmChatTraceEvent;

/**
 * Port for server-side AI observability sinks.
 * Swap or compose adapters (Console, JSONL file, OpenTelemetry OTLP, etc.)
 * without modifying any application service.
 */
export interface AiTraceSink {
	readonly id: string;
	record(event: AiTraceEvent): void | Promise<void>;
}
