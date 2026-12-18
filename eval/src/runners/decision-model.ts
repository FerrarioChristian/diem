import type { EvalEnv } from '../env.js';
import type { CaseOutcome, CaseRunRecord, DecisionTrace } from '../types.js';
import {
	DECISION_CASES,
	gradeDecisionCase,
	type DecisionEvalCase
} from '../decision/cases.js';
import {
	executeLiveMcpAction,
	loadDecisionWorldContext,
	resetLiveTimers,
	startLiveSeedTimer,
	type DecisionWorldContext
} from '../decision/context-provider.js';
import type { DecisionProfile } from '../decision/profiles.js';
import { createDecisionProvider, type DecisionProvider } from '../decision/provider.js';

export interface DecisionModelSuiteOptions {
	env: EvalEnv;
	model: string;
	profiles: DecisionProfile[];
	cases: DecisionEvalCase[];
	lang: 'it' | 'en';
	offline: boolean;
	threshold: number;
}

export function selectDecisionCases(caseFilter?: string, tagFilter?: string): DecisionEvalCase[] {
	let list = [...DECISION_CASES];
	if (tagFilter) {
		const tags = new Set(tagFilter.split(',').map((s) => s.trim()));
		list = list.filter((c) => tags.has(c.tag));
	}
	if (caseFilter) {
		const ids = new Set(caseFilter.split(',').map((s) => s.trim()));
		list = list.filter((c) => ids.has(c.id));
	}
	return list;
}

function buildCaseContext(
	baseContext: DecisionWorldContext,
	evalCase: DecisionEvalCase
): DecisionWorldContext {
	if (!evalCase.seedActiveTimer) {
		return { ...baseContext, activeTimers: [] };
	}
	const timetrackAct = baseContext.activities.find((a) => a.name === 'TimeTrack App');
	if (!timetrackAct) {
		return { ...baseContext, activeTimers: [] };
	}
	return {
		...baseContext,
		activeTimers: [
			{
				kind: 'ACTIVITY',
				targetId: timetrackAct.id,
				label: timetrackAct.name
			}
		]
	};
}

async function runSingleDecisionCase(params: {
	provider: DecisionProvider;
	profile: DecisionProfile;
	evalCase: DecisionEvalCase;
	baseContext: DecisionWorldContext;
	env: EvalEnv;
	lang: 'it' | 'en';
	threshold: number;
}): Promise<CaseRunRecord> {
	const { provider, profile, evalCase, baseContext, env, lang, threshold } = params;
	const promptText = lang === 'en' ? evalCase.promptEn : evalCase.prompt;
	const isLive = baseContext.source === 'mcp-live';

	// Prepare live DB timer state when running against the isolated eval MCP server
	if (isLive && evalCase.task === 'command-router') {
		await resetLiveTimers(env.mcpUrl, env.tokens.full);
		if (evalCase.seedActiveTimer) {
			const timetrackAct = baseContext.activities.find((a) => a.name === 'TimeTrack App');
			if (timetrackAct) {
				await startLiveSeedTimer(env.mcpUrl, env.tokens.full, timetrackAct.id);
			}
		}
	}

	const caseContext = buildCaseContext(baseContext, evalCase);
	const request = profile.buildRequest({
		task: evalCase.task,
		userInput: promptText,
		context: caseContext
	});

	let latencyMs = 0;
	let inputTokens = 0;
	let runtimeError: string | undefined;
	let decisionTrace: DecisionTrace | undefined;
	let checks = [{ name: 'no runtime error', passed: true, detail: 'OK' }];
	let mcpErrorCount = 0;
	let finalText = '';

	try {
		const res = await provider.evaluate(request);
		latencyMs = res.latencyMs;
		inputTokens = res.inputTokens;

		const gate = profile.evaluateGate({
			task: evalCase.task,
			answers: res.answers,
			context: caseContext,
			threshold
		});

		let executedTool: DecisionTrace['executedTool'];
		if (isLive && gate.actionTaken === 'execute' && gate.plannedToolCall) {
			const execRes = await executeLiveMcpAction({
				mcpUrl: env.mcpUrl,
				fullToken: env.tokens.full,
				toolName: gate.plannedToolCall.toolName,
				input: gate.plannedToolCall.input
			});
			executedTool = {
				toolName: gate.plannedToolCall.toolName,
				input: gate.plannedToolCall.input,
				isError: execRes.isError,
				outputText: execRes.outputText
			};
			if (execRes.isError) mcpErrorCount = 1;
		}

		decisionTrace = {
			providerId: res.providerId,
			contextSource: caseContext.source,
			threshold,
			actionTaken: gate.actionTaken,
			actionReason: gate.actionReason,
			resolvedTarget: gate.resolvedTarget,
			executedTool,
			questions: Object.values(res.answers)
		};

		checks = gradeDecisionCase(evalCase, gate, executedTool);
		finalText = `[${gate.actionTaken.toUpperCase()}] ${gate.actionReason}`;
	} catch (err) {
		runtimeError = err instanceof Error ? err.message : String(err);
		checks = [{ name: 'no runtime error', passed: false, detail: runtimeError }];
	} finally {
		if (isLive && evalCase.task === 'command-router') {
			await resetLiveTimers(env.mcpUrl, env.tokens.full).catch(() => {});
		}
	}

	const passed = !runtimeError && checks.every((c) => c.passed);
	const isTimidFallback =
		!runtimeError &&
		!passed &&
		(evalCase.expectedAction === 'execute' || evalCase.expectedAction === 'suggest') &&
		(decisionTrace?.actionTaken === 'escalate' || decisionTrace?.actionTaken === 'abstain');
	const outcome: CaseOutcome = passed ? 'pass' : isTimidFallback ? 'warn' : 'fail';

	return {
		kind: 'decision-model',
		model: provider.model,
		profileId: profile.id,
		tokenScope: caseContext.source,
		thinkingMode: 'off',
		caseId: evalCase.id,
		tag: evalCase.tag,
		prompt: promptText,
		passed,
		outcome,
		checks,
		toolCalls: decisionTrace?.executedTool
			? [
					{
						step: 1,
						toolName: decisionTrace.executedTool.toolName,
						input: decisionTrace.executedTool.input,
						outputText: decisionTrace.executedTool.outputText,
						isError: decisionTrace.executedTool.isError
					}
				]
			: [],
		hallucinatedUuids: [],
		mcpErrorCount,
		steps: 1,
		latencyMs,
		inputTokens,
		outputTokens: 0,
		decision: decisionTrace,
		finalText,
		runtimeError
	};
}

export async function runDecisionModelSuite(
	options: DecisionModelSuiteOptions
): Promise<CaseRunRecord[]> {
	const { env, model, profiles, cases, lang, offline, threshold } = options;

	const provider = createDecisionProvider({
		kind: 'gemini',
		apiKey: env.geminiApiKey,
		model
	});

	const baseContext = await loadDecisionWorldContext({
		mcpUrl: env.mcpUrl,
		fullToken: env.tokens.full,
		forceOffline: offline
	});

	console.log(`[eval] Suite:     decision-model`);
	console.log(`[eval] Provider:  ${provider.id} (${provider.model})`);
	console.log(
		`[eval] Context:   ${baseContext.source} (${baseContext.categories.length} categories, ${baseContext.activities.length} activities, ${baseContext.routines.length} routines)`
	);
	console.log(`[eval] Profiles:  ${profiles.map((p) => p.id).join(', ')}`);
	console.log(`[eval] Threshold: ${threshold}`);
	console.log(`[eval] Cases:     ${cases.length} (lang=${lang})\n`);

	const records: CaseRunRecord[] = [];

	for (const profile of profiles) {
		console.log(`--- Running ${provider.model} / ${profile.id} (${cases.length} cases) ---`);
		for (const evalCase of cases) {
			const rec = await runSingleDecisionCase({
				provider,
				profile,
				evalCase,
				baseContext,
				env,
				lang,
				threshold
			});
			records.push(rec);

			const icon = rec.outcome === 'pass' ? 'PASS' : rec.outcome === 'warn' ? 'WARN' : 'FAIL';
			const action = rec.decision?.actionTaken ?? 'error';
			console.log(
				`  [${icon}] ${rec.caseId.padEnd(36)} ${String(rec.latencyMs).padStart(4)}ms | gate=${action.padEnd(8)} | ${rec.finalText.slice(0, 70)}`
			);
			if (!rec.passed) {
				for (const chk of rec.checks.filter((c) => !c.passed)) {
					console.log(`         x ${chk.name}: ${chk.detail}`);
				}
			}
		}
	}

	return records;
}
