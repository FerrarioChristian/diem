import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, stepCountIs } from 'ai';
import type { EvalEnv } from '../env.js';
import type { AgentProfile } from '../profiles.js';
import { caseCompatibleWithScope } from '../cases.js';
import {
	assertMcpHealthy,
	cleanupActiveTimers,
	connectEvalMcp,
	detectHallucinatedUuids,
	executeDirectMcpTool,
	fetchDemoWorldSnapshot,
	filterToolSet,
	loadToolsWithWriteSet,
	parseMcpToolOutput
} from '../mcp-helpers.js';
import type {
	CaseRunRecord,
	ContextBreakdown,
	DemoWorldSnapshot,
	EvalCase,
	ThinkingModeLabel,
	ToolCallTrace
} from '../types.js';

export interface McpAgentSuiteOptions {
	env: EvalEnv;
	llmBaseUrl: string;
	models: string[];
	profiles: AgentProfile[];
	cases: EvalCase[];
	lang: 'it' | 'en';
	timeoutMs: number;
	maxStepsOverride?: number;
	temperatureOverride?: number;
	thinkingOverride?: boolean;
}

const staticTokenCache = new Map<string, { systemTokens: number; toolsTokens: number }>();

export async function assertLlmReachable(baseUrl: string, apiKey: string): Promise<void> {
	const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
	try {
		const res = await fetch(modelsUrl, {
			headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
			signal: AbortSignal.timeout(5000)
		});
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
	} catch (err) {
		throw new Error(
			`LLM server is not reachable at ${modelsUrl} (${err instanceof Error ? err.message : String(err)}).\n` +
				`Check that llama-server is running on your Windows PC and LLM_BASE_URL in eval/.env.eval matches its LAN IP.`,
			{ cause: err }
		);
	}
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
				...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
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
	baseUrl: string;
	apiKey: string;
	modelId: string;
	profileId: string;
	system: string;
	tools: Record<string, unknown>;
}): Promise<{ systemTokens: number; toolsTokens: number }> {
	const cacheKey = `${params.modelId}|||${params.profileId}`;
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
	baseURL: string,
	apiKey: string,
	enableThinking?: boolean
): ReturnType<typeof createOpenAICompatible> {
	return createOpenAICompatible({
		name: 'local-llm',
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
	baseUrl: string;
	apiKey: string;
	modelId: string;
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
		baseUrl,
		apiKey,
		modelId,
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

	if (evalCase.setup) {
		const setupAction = evalCase.setup(world);
		if (setupAction) {
			await executeDirectMcpTool(mcpUrl, fullToken, setupAction.toolName, setupAction.input);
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

	let writeTools = new Set<string>();

	try {
		const loaded = await loadToolsWithWriteSet(client);
		writeTools = loaded.writeTools;
		const tools = filterToolSet(loaded.tools, profile.allowedTools);
		const maxSteps = maxStepsOverride ?? profile.maxSteps ?? 6;
		const temperature = temperatureOverride ?? profile.temperature ?? 0;

		const system = `${profile.systemPrompt}\n\nToday is ${world.activeDateStr} (tomorrow is ${world.tomorrowDateStr}).`;

		const result = await generateText({
			model: provider.chatModel(modelId),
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
				baseUrl,
				apiKey,
				modelId,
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
				contextLimit: 16384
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
		runtimeError = err instanceof Error ? err.message : String(err);
	} finally {
		await client.close();
		if (evalCase.cleanupTimers) {
			await cleanupActiveTimers(mcpUrl, fullToken).catch(() => {});
		}
		if (evalCase.cleanup) {
			const cleanupAction = evalCase.cleanup(world);
			if (cleanupAction) {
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
		? [{ name: 'no runtime error', passed: false, detail: runtimeError }]
		: evalCase.grade({ world, toolCalls, finalText, hallucinatedUuids, writeTools });

	const passed = !runtimeError && checks.every((c) => c.passed);

	return {
		kind: 'mcp-agent',
		model: modelId,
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
		runtimeError
	};
}

export async function runMcpAgentSuite(options: McpAgentSuiteOptions): Promise<CaseRunRecord[]> {
	const {
		env,
		llmBaseUrl,
		models,
		profiles,
		cases,
		lang,
		timeoutMs,
		maxStepsOverride,
		temperatureOverride,
		thinkingOverride
	} = options;

	if (!env.tokens.full) {
		throw new Error(
			'Missing EVAL_TOKEN_FULL in eval/.env.eval. Run `cd eval && bun run db:up && bun run db:reset` first.'
		);
	}

	await assertMcpHealthy(env.mcpUrl);
	await assertLlmReachable(llmBaseUrl, env.llmApiKey);
	const world = await fetchDemoWorldSnapshot(env.mcpUrl, env.tokens.full);

	console.log(`[eval] Suite:    mcp-agent`);
	console.log(`[eval] MCP:      ${env.mcpUrl} (activeDate=${world.activeDateStr})`);
	console.log(`[eval] LLM:      ${llmBaseUrl}`);
	console.log(`[eval] Models:   ${models.join(', ')}`);
	console.log(`[eval] Profiles: ${profiles.map((p) => p.id).join(', ')}`);
	console.log(`[eval] Cases:    ${cases.length} (lang=${lang})\n`);

	const records: CaseRunRecord[] = [];

	for (const modelId of models) {
		for (const profile of profiles) {
			const token = env.tokens[profile.tokenScope];
			if (!token) {
				throw new Error(`Missing token for scope "${profile.tokenScope}" in eval/.env.eval`);
			}

			const enableThinking = thinkingOverride ?? profile.enableThinking;
			const provider = createLlmProvider(llmBaseUrl, env.llmApiKey, enableThinking);

			const runnableCases = cases.filter((c) => caseCompatibleWithScope(c, profile.tokenScope));
			const thinkingLabel: ThinkingModeLabel =
				enableThinking === undefined ? 'default' : enableThinking ? 'on' : 'off';
			console.log(
				`--- Running ${modelId} / ${profile.id} (thinking=${thinkingLabel}, ${runnableCases.length} cases) ---`
			);

			for (const evalCase of runnableCases) {
				const rec = await runSingleMcpCase({
					provider,
					baseUrl: llmBaseUrl,
					apiKey: env.llmApiKey,
					modelId,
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
				records.push(rec);

				const icon = rec.passed ? 'PASS' : 'FAIL';
				const toolsUsed = rec.toolCalls.map((t) => t.toolName).join(' -> ') || '(none)';
				console.log(
					`  [${icon}] ${rec.caseId.padEnd(28)} ${String(rec.latencyMs).padStart(5)}ms | steps=${rec.steps} | tools=${toolsUsed}`
				);
				if (!rec.passed) {
					for (const chk of rec.checks.filter((c) => !c.passed)) {
						console.log(`         x ${chk.name}: ${chk.detail}`);
					}
				}
			}
		}
	}

	return records;
}
