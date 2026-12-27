import type { EvalEnv } from '../env.js';
import type { CaseOutcome, CaseRunRecord, DecisionTrace, RuntimeErrorKind } from '../types.js';
import { classifyRuntimeError, makeRecordKey } from '../checkpoint.js';
import { DECISION_CASES, gradeDecisionCase, type DecisionEvalCase } from '../decision/cases.js';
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
	retries?: number;
	repeat?: number;
	completedKeys?: ReadonlySet<string>;
	onRecord?: (record: CaseRunRecord) => void;
	shouldStop?: () => boolean;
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
	let errorKind: RuntimeErrorKind | undefined;
	let decisionTrace: DecisionTrace | undefined;
	let checks: Array<{ name: string; passed: boolean; detail: string }>;
	let mcpErrorCount = 0;
	let finalText = '';

	try {
		const res = await provider.evaluate(request);
		latencyMs = res.latencyMs;
		inputTokens = res.inputTokens;

		const gate = profile.evaluateGate({
			task: evalCase.task,
			userInput: promptText,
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
		const classified = classifyRuntimeError(err);
		runtimeError = classified.message;
		errorKind = classified.errorKind;
		checks = [
			{
				name: errorKind === 'timeout' ? 'no timeout error' : 'no runtime error',
				passed: false,
				detail: runtimeError
			}
		];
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
		runner: 'gemini-decisions',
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
		steps: runtimeError ? 0 : 1,
		latencyMs,
		inputTokens,
		outputTokens: 0,
		decision: decisionTrace,
		finalText,
		runtimeError,
		errorKind
	};
}

export async function runDecisionModelSuite(
	options: DecisionModelSuiteOptions
): Promise<CaseRunRecord[]> {
	const {
		env,
		model,
		profiles,
		cases,
		lang,
		offline,
		threshold,
		retries = 1,
		repeat = 1,
		completedKeys,
		onRecord,
		shouldStop
	} = options;
	const repeatCount = Math.max(1, Math.floor(repeat));
	const iterations = Array.from({ length: repeatCount }, (_, i) => i + 1);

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
	console.log(`[eval] Cases:     ${cases.length} (lang=${lang}, retries=${retries})\n`);

	const records: CaseRunRecord[] = [];
	const maxAttempts = Math.max(1, 1 + Math.max(0, retries));

	for (const profile of profiles) {
		if (shouldStop?.()) break;
		const pendingWork: Array<{ evalCase: DecisionEvalCase; iteration?: number }> = [];
		for (const iteration of iterations) {
			for (const evalCase of cases) {
				const iterField = repeatCount > 1 ? iteration : undefined;
				if (
					!completedKeys?.has(
						makeRecordKey({
							runner: 'gemini-decisions',
							model: provider.model,
							profileId: profile.id,
							caseId: evalCase.id,
							iteration: iterField
						})
					)
				) {
					pendingWork.push({ evalCase, iteration: iterField });
				}
			}
		}
		if (pendingWork.length === 0) {
			console.log(
				`--- Skipping ${provider.model} / ${profile.id} (${cases.length * repeatCount} runs already completed) ---`
			);
			continue;
		}

		console.log(
			`--- Running ${provider.model} / ${profile.id} (${pendingWork.length} pending) ---`
		);
		for (const { evalCase, iteration } of pendingWork) {
			if (shouldStop?.()) break;

			let rec!: CaseRunRecord;
			let attempt = 0;
			while (attempt < maxAttempts) {
				attempt++;
				rec = await runSingleDecisionCase({
					provider,
					profile,
					evalCase,
					baseContext,
					env,
					lang,
					threshold
				});
				rec.attempts = attempt;
				if (iteration !== undefined) rec.iteration = iteration;
				if (!rec.runtimeError || attempt >= maxAttempts || shouldStop?.()) break;
				console.log(
					`  [RETRY ${attempt}/${maxAttempts - 1}] ${evalCase.id} (${rec.errorKind ?? 'runtime'})`
				);
			}

			records.push(rec);
			onRecord?.(rec);

			const icon = rec.outcome === 'pass' ? 'PASS' : rec.outcome === 'warn' ? 'WARN' : 'FAIL';
			const action = rec.decision?.actionTaken ?? 'error';
			const iterTag = iteration !== undefined ? ` #${iteration}` : '';
			console.log(
				`  [${icon}] ${(rec.caseId + iterTag).padEnd(38)} ${String(rec.latencyMs).padStart(4)}ms | gate=${action.padEnd(8)} | ${rec.finalText.slice(0, 70)}`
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
