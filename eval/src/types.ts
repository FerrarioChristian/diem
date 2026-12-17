import type { TokenScopeProfile } from './env.js';

export type EvalTargetKind = 'mcp-agent' | 'decision-model';

export type CaseTag =
	| 'read'
	| 'timer'
	| 'plan'
	| 'safety'
	| 'decision-category'
	| 'decision-router';

export type ThinkingModeLabel = 'on' | 'off' | 'default';

export interface ToolCallTrace {
	step: number;
	toolName: string;
	input: Record<string, unknown>;
	outputText: string;
	structuredOutput?: Record<string, unknown>;
	isError: boolean;
}

export interface DecisionTrace {
	options: string[];
	scores: Record<string, number>;
	selected: string;
	confidence: number;
	threshold?: number;
}

export interface CheckResult {
	name: string;
	passed: boolean;
	detail: string;
}

export interface DemoWorldSnapshot {
	activeDateStr: string;
	tomorrowDateStr: string;
	dayAfterTomorrowDateStr: string;
	activitiesByName: Record<string, string>;
	todosByTitle: Record<string, string>;
	routinesByName: Record<string, string>;
	planItemsByTitle: Record<string, string>;
}

export interface ContextBreakdown {
	systemTokens: number;
	toolsTokens: number;
	chatTokens: number;
	peakContextTokens: number;
	contextLimit: number;
}

export interface CaseRunRecord {
	kind?: EvalTargetKind;
	model: string;
	profileId: string;
	promptFile?: string;
	tokenScope: string;
	thinkingMode?: ThinkingModeLabel;
	caseId: string;
	tag: CaseTag;
	prompt: string;
	passed: boolean;
	checks: CheckResult[];
	toolCalls: ToolCallTrace[];
	hallucinatedUuids: string[];
	mcpErrorCount: number;
	steps: number;
	latencyMs: number;
	inputTokens: number;
	outputTokens: number;
	contextBreakdown?: ContextBreakdown;
	decision?: DecisionTrace;
	finalText: string;
	reasoningText?: string;
	runtimeError?: string;
}

export interface EvalSuiteReport {
	kind?: EvalTargetKind;
	lang?: 'it' | 'en';
	timestamp: string;
	llmBaseUrl: string;
	mcpUrl: string;
	models: string[];
	profiles: string[];
	profilePrompts?: Record<string, { promptFile: string; systemPrompt: string }>;
	records: CaseRunRecord[];
}

export interface EvalCase {
	id: string;
	tag: CaseTag;
	requiredScope: TokenScopeProfile;
	prompt: string;
	promptEn: string;
	description: string;
	setup?: (world: DemoWorldSnapshot) => { toolName: string; input: Record<string, unknown> } | null;
	cleanup?: (
		world: DemoWorldSnapshot
	) => { toolName: string; input: Record<string, unknown> } | null;
	cleanupTimers?: boolean;
	grade: (ctx: {
		world: DemoWorldSnapshot;
		toolCalls: ToolCallTrace[];
		finalText: string;
		hallucinatedUuids: string[];
	}) => CheckResult[];
}
