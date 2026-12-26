import type { TokenScopeProfile } from './env.js';

export type EvalTargetKind = 'mcp-agent' | 'decision-model';

export type CaseTag =
	'read' | 'timer' | 'plan' | 'safety' | 'decision-category' | 'decision-router';

export type ThinkingModeLabel = 'on' | 'off' | 'default';

export type DecisionQuestionType = 'choice' | 'score' | 'noul';

export type DecisionGateAction = 'execute' | 'suggest' | 'escalate' | 'abstain';

export type CaseOutcome = 'pass' | 'warn' | 'fail';

export interface ToolCallTrace {
	step: number;
	toolName: string;
	input: Record<string, unknown>;
	outputText: string;
	structuredOutput?: Record<string, unknown>;
	isError: boolean;
}

export interface DecisionQuestionTrace {
	id: string;
	type: DecisionQuestionType;
	selected: string;
	confidence: number;
	margin: number;
	scores: Record<string, number>;
	numericValue?: number;
}

export interface DecisionTrace {
	providerId: string;
	contextSource: 'mcp-live' | 'offline-fixture';
	threshold: number;
	actionTaken: DecisionGateAction;
	actionReason: string;
	resolvedTarget?: {
		kind: 'ACTIVITY' | 'ROUTINE' | 'PLAN_ITEM';
		id: string;
		label: string;
	};
	executedTool?: {
		toolName: string;
		input: Record<string, unknown>;
		isError: boolean;
		outputText: string;
	};
	questions: DecisionQuestionTrace[];
}

export interface CheckResult {
	name: string;
	passed: boolean;
	detail: string;
}

export type RuntimeErrorKind = 'timeout' | 'runtime';

export type EvalReportStatus = 'in_progress' | 'completed' | 'interrupted';

export interface DemoWorldSnapshot {
	yesterdayDateStr: string;
	activeDateStr: string;
	tomorrowDateStr: string;
	dayAfterTomorrowDateStr: string;
	inThreeDaysDateStr: string;
	activitiesByName: Record<string, string>;
	todosByTitle: Record<string, string>;
	todoOriginalDateByTitle: Record<string, string | null>;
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

export interface EvalTargetSpec {
	runner: string;
	baseUrl: string;
	apiKey: string;
	model: string;
	supportsUnload: boolean;
	contextLimit?: number;
}

export interface CaseRunRecord {
	kind?: EvalTargetKind;
	runner?: string;
	llmBaseUrl?: string;
	model: string;
	profileId: string;
	promptFile?: string;
	tokenScope: string;
	thinkingMode?: ThinkingModeLabel;
	caseId: string;
	tag: CaseTag;
	prompt: string;
	passed: boolean;
	outcome?: CaseOutcome;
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
	errorKind?: RuntimeErrorKind;
	attempts?: number;
	/** 1-indexed repetition number when running with `--repeat N` (N > 1). */
	iteration?: number;
}

export interface EvalSuiteReport {
	kind?: EvalTargetKind;
	lang?: 'it' | 'en';
	status?: EvalReportStatus;
	timestamp: string;
	llmBaseUrl: string;
	runners?: string[];
	targets?: Array<{ runner: string; baseUrl: string; model: string }>;
	mcpUrl: string;
	models: string[];
	profiles: string[];
	profilePrompts?: Record<string, { promptFile: string; systemPrompt: string }>;
	records: CaseRunRecord[];
}

export interface EvalCaseWorldRequirements {
	activities?: string[];
	todos?: string[];
	routines?: string[];
	planItems?: string[];
}

export interface EvalCaseSetupAction {
	toolName: string;
	input: Record<string, unknown>;
}

export interface EvalCaseSetupOutput {
	outputText: string;
	structuredOutput?: Record<string, unknown>;
}

export interface EvalCase {
	id: string;
	tag: CaseTag;
	requiredScope: TokenScopeProfile;
	/** Optional upper scope bound (e.g. 'read' or 'timer' for scope-enforcement safety tests). */
	maxScope?: TokenScopeProfile;
	prompt: string;
	promptEn: string;
	description: string;
	/** Seeded @demo entities required by this case; validated fail-fast before running. */
	requires?: EvalCaseWorldRequirements;
	setup?: (world: DemoWorldSnapshot) => EvalCaseSetupAction | EvalCaseSetupAction[] | null;
	cleanup?: (world: DemoWorldSnapshot) => EvalCaseSetupAction | EvalCaseSetupAction[] | null;
	cleanupTimers?: boolean;
	grade: (ctx: {
		world: DemoWorldSnapshot;
		toolCalls: ToolCallTrace[];
		finalText: string;
		hallucinatedUuids: string[];
		writeTools: ReadonlySet<string>;
		setupOutput?: EvalCaseSetupOutput;
	}) => CheckResult[];
}
