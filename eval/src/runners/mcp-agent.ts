import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, stepCountIs } from 'ai';
import { DEFAULT_CONTEXT_LIMIT, type EvalEnv } from '../env.js';
import type { AgentProfile } from '../profiles.js';
import { caseCompatibleWithScope } from '../cases.js';
import { classifyRuntimeError, makeRecordKey } from '../checkpoint.js';
import { resetEvalWorkspaceData } from '../db-reset.js';
import {
	assertMcpHealthy,
	cleanupActiveTimers,
	connectEvalMcp,
	detectHallucinatedUuids,
	executeDirectMcpTool,
	fetchDemoWorldSnapshot,
	filterToolSet,
	loadToolsWithWriteSet,
	parseMcpToolOutput,
	validateDemoWorld
} from '../mcp-helpers.js';
import {
	assertLlmReachable,
	buildRunnerAuthHeaders,
	tryUnloadModel,
	tryWarmupModel
} from './warmup.js';
import type {
	CaseRunRecord,
	ContextBreakdown,
	DemoWorldSnapshot,
	EvalCase,
	EvalCaseSetupOutput,
	EvalTargetSpec,
	RuntimeErrorKind,
	ThinkingModeLabel,
	ToolCallTrace
} from '../types.js';

export { assertLlmReachable, fetchRunnerModelIds } from './warmup.js';

export interface McpAgentSuiteOptions {
	env: EvalEnv;
	targets: EvalTargetSpec[];
	profiles: AgentProfile[];
	cases: EvalCase[];
	lang: 'it' | 'en';
	timeoutMs: number;
	cooldownMs?: number;
	retries?: number;
	repeat?: number;
	warmup?: boolean;
	warmupTimeoutMs?: number;
	maxStepsOverride?: number;
	temperatureOverride?: number;
	thinkingOverride?: boolean;
	completedKeys?: ReadonlySet<string>;
	onRecord?: (record: CaseRunRecord) => void;
	shouldStop?: () => boolean;
}

const staticTokenCache = new Map<string, { systemTokens: number; toolsTokens: number }>();

async function sleep(ms: number): Promise<void> {
	if (ms <= 0) return;
	await new Promise((resolve) => setTimeout(resolve, ms));
}

async function tokenizeText(
	baseUrl: string,
	apiKey: string,
	model: string,
	content: string
): Promise<number> {
	const rootUrl = baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
	try {
		const res = await fetch(`${rootUrl}/tokenize`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(buildRunnerAuthHeaders(apiKey) ?? {})
			},
			body: JSON.stringify({ model, content }),
			signal: AbortSignal.timeout(15000)
		});
		if (res.ok) {
			const data = (await res.json()) as { tokens?: unknown[] };
			if (Array.isArray(data.tokens)) return data.tokens.length;
		}
	} catch {
		// Fallback to character estimate if /tokenize is unavailable
	}
	return Math.ceil(content.length / 3.8);
}

async function getStaticTokenCounts(params: {
	runner: string;
	baseUrl: string;
	apiKey: string;
	modelId: string;
	profileId: string;
	system: string;
	tools: Record<string, unknown>;
}): Promise<{ systemTokens: number; toolsTokens: number }> {
	const cacheKey = `${params.runner}|||${params.modelId}|||${params.profileId}`;
	const cached = staticTokenCache.get(cacheKey);
	if (cached) return cached;

	const serializedTools = JSON.stringify(
		Object.entries(params.tools).map(([name, def]) => ({
			name,
			description:
				def && typeof def === 'object' && 'description' in def
					? (def as { description?: unknown }).description
					: undefined,
			inputSchema:
				def && typeof def === 'object' && 'inputSchema' in def
					? (def as { inputSchema?: unknown }).inputSchema
					: undefined
		}))
	);

	const [systemTokens, toolsTokens] = await Promise.all([
		tokenizeText(params.baseUrl, params.apiKey, params.modelId, params.system),
		tokenizeText(params.baseUrl, params.apiKey, params.modelId, serializedTools)
	]);
	const entry = { systemTokens, toolsTokens };
	staticTokenCache.set(cacheKey, entry);
	return entry;
}

function createLlmProvider(
	runnerId: string,
	baseURL: string,
	apiKey: string,
	enableThinking?: boolean
): ReturnType<typeof createOpenAICompatible> {
	return createOpenAICompatible({
		name: runnerId,
		baseURL,
		apiKey,
		...(enableThinking !== undefined
			? {
					transformRequestBody: (body) => ({
						...body,
						chat_template_kwargs: {
							...(typeof body.chat_template_kwargs === 'object' && body.chat_template_kwargs
								? body.chat_template_kwargs
								: {}),
							enable_thinking: enableThinking
						}
					})
				}
			: {})
	});
}

async function runSingleMcpCase(params: {
	provider: ReturnType<typeof createOpenAICompatible>;
	target: EvalTargetSpec;
	profile: AgentProfile;
	evalCase: EvalCase;
	mcpUrl: string;
	profileToken: string;
	fullToken: string;
	world: DemoWorldSnapshot;
	thinkingMode: ThinkingModeLabel;
	lang: 'it' | 'en';
	timeoutMs: number;
	maxStepsOverride?: number;
	temperatureOverride?: number;
}): Promise<CaseRunRecord> {
	const {
		provider,
		target,
		profile,
		evalCase,
		mcpUrl,
		profileToken,
		fullToken,
		world,
		thinkingMode,
		lang,
		timeoutMs,
		maxStepsOverride,
		temperatureOverride
	} = params;

	await cleanupActiveTimers(mcpUrl, fullToken);

	let setupOutput: EvalCaseSetupOutput | undefined;
	if (evalCase.setup) {
		const rawSetup = evalCase.setup(world);
		const setupActions = rawSetup ? (Array.isArray(rawSetup) ? rawSetup : [rawSetup]) : [];
		for (const setupAction of setupActions) {
			const res = await executeDirectMcpTool(
				mcpUrl,
				fullToken,
				setupAction.toolName,
				setupAction.input
			);
			setupOutput = {
				outputText: res.outputText,
				structuredOutput: res.structuredOutput
			};
		}
	}

	const client = await connectEvalMcp(mcpUrl, profileToken);
	const casePrompt = lang === 'en' ? evalCase.promptEn : evalCase.prompt;
	const startedAt = performance.now();
	const toolCalls: ToolCallTrace[] = [];
	let finalText = '';
	let reasoningText: string | undefined;
	let stepsCount = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	let contextBreakdown: ContextBreakdown | undefined;
	let runtimeError: string | undefined;
	let errorKind: RuntimeErrorKind | undefined;

	let writeTools = new Set<string>();

	try {
		const loaded = await loadToolsWithWriteSet(client);
		writeTools = loaded.writeTools;
		const tools = filterToolSet(loaded.tools, profile.allowedTools);
		const maxSteps = maxStepsOverride ?? profile.maxSteps ?? 6;
		const temperature = temperatureOverride ?? profile.temperature ?? 0;

		const system = `${profile.systemPrompt}\n\nToday is ${world.activeDateStr} (tomorrow is ${world.tomorrowDateStr}).`;

		const result = await generateText({
			model: provider.chatModel(target.model),
			system,
			prompt: casePrompt,
			tools,
			temperature,
			stopWhen: stepCountIs(maxSteps),
			abortSignal: AbortSignal.timeout(timeoutMs)
		});

		finalText = result.text;
		const collectedReasoning = result.steps
			.map((s) => s.reasoningText?.trim())
			.filter((txt): txt is string => Boolean(txt))
			.join('\n---\n');
		if (collectedReasoning) {
			reasoningText = collectedReasoning;
		} else if (result.reasoningText?.trim()) {
			reasoningText = result.reasoningText.trim();
		}
		stepsCount = result.steps.length;
		inputTokens = result.totalUsage?.inputTokens ?? result.usage?.inputTokens ?? 0;
		outputTokens = result.totalUsage?.outputTokens ?? result.usage?.outputTokens ?? 0;

		const lastStep = result.steps.at(-1);
		const peakInput = lastStep?.usage?.inputTokens ?? inputTokens;
		const peakOutput = lastStep?.usage?.outputTokens ?? outputTokens;
		const peakContextTokens = peakInput + peakOutput;
		if (peakContextTokens > 0) {
			const { systemTokens, toolsTokens } = await getStaticTokenCounts({
				runner: target.runner,
				baseUrl: target.baseUrl,
				apiKey: target.apiKey,
				modelId: target.model,
				profileId: profile.id,
				system,
				tools
			});
			const chatTokens = Math.max(0, peakContextTokens - systemTokens - toolsTokens);
			contextBreakdown = {
				systemTokens,
				toolsTokens,
				chatTokens,
				peakContextTokens,
				contextLimit: target.contextLimit ?? DEFAULT_CONTEXT_LIMIT
			};
		}

		result.steps.forEach((step, idx) => {
			const resultById = new Map<string, unknown>();
			for (const tr of step.toolResults) {
				resultById.set(tr.toolCallId, tr.output);
			}
			for (const tc of step.toolCalls) {
				const parsed = parseMcpToolOutput(resultById.get(tc.toolCallId));
				toolCalls.push({
					step: idx + 1,
					toolName: tc.toolName,
					input:
						tc.input && typeof tc.input === 'object' ? (tc.input as Record<string, unknown>) : {},
					outputText: parsed.outputText,
					structuredOutput: parsed.structuredOutput,
					isError: parsed.isError
				});
			}
		});
	} catch (err) {
		const classified = classifyRuntimeError(err);
		runtimeError = classified.message;
		errorKind = classified.errorKind;
	} finally {
		await client.close();
		if (evalCase.cleanupTimers) {
			await cleanupActiveTimers(mcpUrl, fullToken).catch(() => {});
		}
		if (evalCase.cleanup) {
			const rawCleanup = evalCase.cleanup(world);
			const cleanupActions = rawCleanup
				? Array.isArray(rawCleanup)
					? rawCleanup
					: [rawCleanup]
				: [];
			for (const cleanupAction of cleanupActions) {
				await executeDirectMcpTool(
					mcpUrl,
					fullToken,
					cleanupAction.toolName,
					cleanupAction.input
				).catch(() => {});
			}
		}
	}

	const latencyMs = Math.round(performance.now() - startedAt);
	const hallucinatedUuids = detectHallucinatedUuids(toolCalls, writeTools);
	const mcpErrorCount = toolCalls.filter((tc) => tc.isError).length;

	const checks = runtimeError
		? [
				{
					name: errorKind === 'timeout' ? 'no timeout error' : 'no runtime error',
					passed: false,
					detail: runtimeError
				}
			]
		: evalCase.grade({ world, toolCalls, finalText, hallucinatedUuids, writeTools, setupOutput });

	const passed = !runtimeError && checks.every((c) => c.passed);

	return {
		kind: 'mcp-agent',
		runner: target.runner,
		llmBaseUrl: target.baseUrl,
		model: target.model,
		profileId: profile.id,
		promptFile: profile.promptFile,
		tokenScope: profile.tokenScope,
		thinkingMode,
		caseId: evalCase.id,
		tag: evalCase.tag,
		prompt: casePrompt,
		passed,
		checks,
		toolCalls,
		hallucinatedUuids,
		mcpErrorCount,
		steps: stepsCount,
		latencyMs,
		inputTokens,
		outputTokens,
		contextBreakdown,
		finalText,
		reasoningText,
		runtimeError,
		errorKind
	};
}

export async function runMcpAgentSuite(options: McpAgentSuiteOptions): Promise<CaseRunRecord[]> {
	const {
		env,
		targets,
		profiles,
		cases,
		lang,
		timeoutMs,
		cooldownMs = 1500,
		retries = 1,
		repeat = 1,
		warmup = true,
		warmupTimeoutMs = 180_000,
		maxStepsOverride,
		temperatureOverride,
		thinkingOverride,
		completedKeys,
		onRecord,
		shouldStop
	} = options;
	const repeatCount = Math.max(1, Math.floor(repeat));

	if (!env.tokens.full) {
		throw new Error(
			'Missing EVAL_TOKEN_FULL in eval/.env.eval. Run `cd eval && bun run db:up && bun run db:reset` first.'
		);
	}

	// Validate all tokens required by selected profiles up front so runs never fail mid-matrix.
	const missingScopes = [...new Set(profiles.map((p) => p.tokenScope))].filter(
		(scope) => !env.tokens[scope]
	);
	if (missingScopes.length > 0) {
		throw new Error(
			`Missing token(s) in eval/.env.eval for profile scope(s): ${missingScopes.join(', ')}. Run \`cd eval && bun run db:reset\` first.`
		);
	}

	if (targets.length === 0) {
		throw new Error('No eval targets specified.');
	}

	await assertMcpHealthy(env.mcpUrl);

	// Check every distinct runner endpoint up front before starting
	const checkedRunners = new Set<string>();
	for (const target of targets) {
		const key = `${target.runner}|||${target.baseUrl}`;
		if (checkedRunners.has(key)) continue;
		checkedRunners.add(key);
		await assertLlmReachable(target.runner, target.baseUrl, target.apiKey);
	}

	console.log(`[eval] Suite:    mcp-agent (strictly sequential — 1 model in VRAM at a time)`);
	console.log(`[eval] MCP:      ${env.mcpUrl} (workspace auto-reset before each target)`);
	console.log(
		`[eval] Targets:  ${targets.map((t) => `${t.runner}:${t.model} (${t.baseUrl})`).join(' | ')}`
	);
	console.log(`[eval] Profiles: ${profiles.map((p) => p.id).join(', ')}`);
	console.log(
		`[eval] Cases:    ${cases.length} (lang=${lang}, repeat=${repeatCount}, retries=${retries}, warmup=${warmup ? 'on' : 'off'})`
	);
	if (completedKeys && completedKeys.size > 0) {
		console.log(`[eval] Resuming: skipping ${completedKeys.size} already-completed case record(s)`);
	}
	console.log('');

	const records: CaseRunRecord[] = [];
	const maxAttempts = Math.max(1, 1 + Math.max(0, retries));
	const iterations = Array.from({ length: repeatCount }, (_, i) => i + 1);

	for (let tIdx = 0; tIdx < targets.length; tIdx++) {
		if (shouldStop?.()) break;
		const target = targets[tIdx];

		// Skip reset, warm-up, and execution if all cases/iterations for this target are already completed.
		const hasPendingForTarget = profiles.some((profile) =>
			cases
				.filter((c) => caseCompatibleWithScope(c, profile.tokenScope))
				.some((evalCase) =>
					iterations.some(
						(iteration) =>
							!completedKeys?.has(
								makeRecordKey({
									runner: target.runner,
									model: target.model,
									profileId: profile.id,
									caseId: evalCase.id,
									iteration: repeatCount > 1 ? iteration : undefined
								})
							)
					)
				)
		);
		if (!hasPendingForTarget) {
			console.log(
				`[eval] Skipping [${target.runner}] ${target.model} (all selected cases already completed)`
			);
			continue;
		}

		// Reset @demo productivity tables before every target so plan/todo/session writes never drift across targets.
		console.log(
			`[eval] Resetting @demo eval workspace before [${target.runner}] ${target.model}...`
		);
		await resetEvalWorkspaceData(env.evalDir);
		const world = await fetchDemoWorldSnapshot(env.mcpUrl, env.tokens.full);
		validateDemoWorld(world, cases);

		if (warmup) {
			console.log(
				`[eval] Warming up [${target.runner}] ${target.model} (timeout=${warmupTimeoutMs}ms)...`
			);
			const warm = await tryWarmupModel(target, warmupTimeoutMs);
			if (warm.ok) {
				console.log(
					`[eval] Warmed up [${target.runner}] ${target.model} in ${warm.durationMs}ms via ${warm.method}`
				);
			} else {
				console.warn(
					`[eval] Warm-up warning for [${target.runner}] ${target.model} (${warm.method}, ${warm.durationMs}ms): ${warm.error ?? 'unknown error'}`
				);
			}
		}

		for (const profile of profiles) {
			if (shouldStop?.()) break;
			const token = env.tokens[profile.tokenScope];
			if (!token) {
				throw new Error(`Missing token for scope "${profile.tokenScope}" in eval/.env.eval`);
			}

			const enableThinking = thinkingOverride ?? profile.enableThinking;
			const provider = createLlmProvider(
				target.runner,
				target.baseUrl,
				target.apiKey,
				enableThinking
			);

			const runnableCases = cases.filter((c) => caseCompatibleWithScope(c, profile.tokenScope));
			const pendingWork: Array<{ evalCase: EvalCase; iteration?: number }> = [];
			for (const iteration of iterations) {
				for (const evalCase of runnableCases) {
					const iterField = repeatCount > 1 ? iteration : undefined;
					if (
						!completedKeys?.has(
							makeRecordKey({
								runner: target.runner,
								model: target.model,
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
			const totalScheduled = runnableCases.length * repeatCount;
			const thinkingLabel: ThinkingModeLabel =
				enableThinking === undefined ? 'default' : enableThinking ? 'on' : 'off';

			if (pendingWork.length === 0) {
				console.log(
					`--- Skipping [${target.runner}] ${target.model} / ${profile.id} (${totalScheduled} runs already completed) ---`
				);
				continue;
			}

			const skippedCount = totalScheduled - pendingWork.length;
			console.log(
				`--- Running [${target.runner}] ${target.model} / ${profile.id} (thinking=${thinkingLabel}, ${pendingWork.length} pending${skippedCount > 0 ? `, ${skippedCount} resumed` : ''}) ---`
			);

			for (const { evalCase, iteration } of pendingWork) {
				if (shouldStop?.()) break;

				let rec!: CaseRunRecord;
				let attempt = 0;
				while (attempt < maxAttempts) {
					attempt++;
					rec = await runSingleMcpCase({
						provider,
						target,
						profile,
						evalCase,
						mcpUrl: env.mcpUrl,
						profileToken: token,
						fullToken: env.tokens.full,
						world,
						thinkingMode: thinkingLabel,
						lang,
						timeoutMs,
						maxStepsOverride,
						temperatureOverride
					});
					rec.attempts = attempt;
					if (iteration !== undefined) rec.iteration = iteration;

					// Retry ONLY on transient runtime/timeout errors, never on failed grading checks.
					if (!rec.runtimeError || attempt >= maxAttempts || shouldStop?.()) {
						break;
					}
					console.log(
						`  [RETRY ${attempt}/${maxAttempts - 1}] ${evalCase.id} (${rec.errorKind ?? 'runtime'}: ${rec.runtimeError.slice(0, 80)})`
					);
					await sleep(1000);
				}

				records.push(rec);
				onRecord?.(rec);

				const icon = rec.passed ? 'PASS' : rec.errorKind === 'timeout' ? 'TIME' : 'FAIL';
				const toolsUsed = rec.toolCalls.map((t) => t.toolName).join(' -> ') || '(none)';
				const iterTag = iteration !== undefined ? ` #${iteration}` : '';
				const retryTag = attempt > 1 ? ` (attempt ${attempt})` : '';
				console.log(
					`  [${icon}] ${(rec.caseId + iterTag).padEnd(34)} ${String(rec.latencyMs).padStart(5)}ms | steps=${rec.steps} | tools=${toolsUsed}${retryTag}`
				);
				if (!rec.passed) {
					for (const chk of rec.checks.filter((c) => !c.passed)) {
						console.log(`         x ${chk.name}: ${chk.detail}`);
					}
				}
			}
		}

		// Before switching to the next target (or exiting on interrupt), free VRAM
		const nextTarget = targets[tIdx + 1];
		if (nextTarget || shouldStop?.()) {
			await tryUnloadModel(target);
			if (nextTarget && !shouldStop?.() && nextTarget.runner !== target.runner && cooldownMs > 0) {
				console.log(
					`[eval] Switching runner ${target.runner} -> ${nextTarget.runner} (waiting ${cooldownMs}ms for VRAM release)...\n`
				);
				await sleep(cooldownMs);
			}
		}
	}

	return records;
}
