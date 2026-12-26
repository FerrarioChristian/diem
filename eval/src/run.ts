import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadEvalEnv, type EvalEnv, type RunnerConfig } from './env.js';
import { resolveProfiles } from './profiles.js';
import { EVAL_CASES } from './cases.js';
import {
	buildReportJsonPath,
	loadResumeReport,
	upsertRecord,
	writeReportAtomic
} from './checkpoint.js';
import { printTerminalSummary } from './report.js';
import { fetchRunnerModelIds, runMcpAgentSuite } from './runners/mcp-agent.js';
import { runDecisionModelSuite, selectDecisionCases } from './runners/decision-model.js';
import { resolveDecisionProfiles } from './decision/profiles.js';
import type {
	CaseTag,
	EvalCase,
	EvalSuiteReport,
	EvalTargetKind,
	EvalTargetSpec
} from './types.js';

function parseCli() {
	try {
		const { values } = parseArgs({
			args: Bun.argv.slice(2),
			options: {
				suite: { type: 'string', short: 's' },
				profiles: { type: 'string', short: 'p' },
				models: { type: 'string', short: 'm' },
				runner: { type: 'string', short: 'r' },
				runners: { type: 'string' },
				targets: { type: 'string' },
				'base-url': { type: 'string' },
				'api-key': { type: 'string' },
				'cooldown-ms': { type: 'string' },
				'list-models': { type: 'boolean' },
				cases: { type: 'string', short: 'c' },
				tag: { type: 'string', short: 't' },
				'max-steps': { type: 'string' },
				temperature: { type: 'string' },
				thinking: { type: 'string' },
				lang: { type: 'string', short: 'l' },
				'timeout-ms': { type: 'string' },
				retries: { type: 'string' },
				repeat: { type: 'string' },
				'fail-under': { type: 'string' },
				'no-warmup': { type: 'boolean' },
				'warmup-timeout-ms': { type: 'string' },
				resume: { type: 'string' },
				'retry-errors': { type: 'boolean' },
				offline: { type: 'boolean' },
				threshold: { type: 'string' },
				help: { type: 'boolean', short: 'h' }
			}
		});
		return values;
	} catch (err) {
		throw new Error(
			`${err instanceof Error ? err.message : String(err)}\nRun \`bun run eval -- --help\` to inspect valid CLI flags.`,
			{ cause: err }
		);
	}
}

function selectMcpCases(caseFilter?: string, tagFilter?: string): EvalCase[] {
	let list = [...EVAL_CASES];
	if (tagFilter) {
		const tags = new Set(tagFilter.split(',').map((s) => s.trim()) as CaseTag[]);
		list = list.filter((c) => tags.has(c.tag));
	}
	if (caseFilter) {
		const ids = new Set(caseFilter.split(',').map((s) => s.trim()));
		list = list.filter((c) => ids.has(c.id));
	}
	return list;
}

function getRunnerOrThrow(env: EvalEnv, id: string): RunnerConfig {
	const found = env.runners[id];
	if (!found) {
		const available = Object.keys(env.runners).join(', ');
		throw new Error(
			`Unknown runner "${id}". Configured runners in eval/.env.eval: ${available || '(none)'}`
		);
	}
	return found;
}

async function resolveMcpTargets(
	env: EvalEnv,
	cli: ReturnType<typeof parseCli>
): Promise<EvalTargetSpec[]> {
	// 1. Explicit per-runner targets: --targets llama-cpp:modelA,unsloth:modelB
	if (cli.targets) {
		const specs: EvalTargetSpec[] = [];
		for (const rawItem of cli.targets
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean)) {
			const colonIdx = rawItem.indexOf(':');
			if (colonIdx === -1) {
				throw new Error(
					`Invalid --targets entry "${rawItem}". Expected format: <runner>:<model> (e.g. llama-cpp:gemma-4-12b-it-Q4_K_M,unsloth:gemma-4-12b)`
				);
			}
			const runnerId = rawItem.slice(0, colonIdx).trim();
			const model = rawItem.slice(colonIdx + 1).trim();
			if (!runnerId || !model) {
				throw new Error(
					`Invalid --targets entry "${rawItem}". Both runner and model are required.`
				);
			}
			const runner = getRunnerOrThrow(env, runnerId);
			specs.push({
				runner: runner.id,
				baseUrl: runner.baseUrl,
				apiKey: runner.apiKey,
				model,
				supportsUnload: runner.supportsUnload,
				contextLimit: runner.contextLimit
			});
		}
		return specs;
	}

	const discoverAllModels = cli.models?.trim().toLowerCase() === 'all';
	const explicitModels = discoverAllModels
		? []
		: (cli.models || env.llmModel)
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);

	// 2. Ad-hoc --base-url override
	if (cli['base-url']) {
		const baseUrl = cli['base-url'].trim().replace(/\/+$/, '');
		const apiKey = cli['api-key'] ?? env.llmApiKey;
		const runnerId = cli.runner?.trim() || 'custom';
		const resolvedModels = discoverAllModels
			? await fetchRunnerModelIds({
					id: runnerId,
					baseUrl,
					apiKey,
					supportsUnload: false,
					contextLimit: 16384
				})
			: explicitModels;
		if (resolvedModels.length === 0) {
			throw new Error(`No models available on ad-hoc runner "${runnerId}" (${baseUrl}).`);
		}
		return resolvedModels.map((model) => ({
			runner: runnerId,
			baseUrl,
			apiKey,
			model,
			supportsUnload: false
		}));
	}

	// 3. One or multiple configured runners: --runners llama-cpp,unsloth (or --runners all / --runner unsloth)
	const runnerRaw = cli.runners || cli.runner || env.defaultRunner;
	const runnerIds =
		runnerRaw.trim().toLowerCase() === 'all'
			? Object.keys(env.runners)
			: runnerRaw
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean);

	const specs: EvalTargetSpec[] = [];
	for (const rId of runnerIds) {
		const runner = getRunnerOrThrow(env, rId);
		let runnerModels: string[];
		if (discoverAllModels) {
			runnerModels = await fetchRunnerModelIds(runner);
			if (runnerModels.length === 0) {
				console.warn(
					`[eval] Warning: runner "${runner.id}" (${runner.baseUrl}) exposed 0 models via GET /models; skipping.`
				);
			}
		} else {
			runnerModels = cli.models
				? explicitModels
				: [runner.defaultModel || env.llmModel].filter(Boolean);
		}
		for (const model of runnerModels) {
			specs.push({
				runner: runner.id,
				baseUrl: runner.baseUrl,
				apiKey: runner.apiKey,
				model,
				supportsUnload: runner.supportsUnload,
				contextLimit: runner.contextLimit
			});
		}
	}
	return specs;
}

async function listAllRunnerModels(env: EvalEnv): Promise<void> {
	console.log('Configured runners in eval/.env.eval:\n');
	for (const runner of Object.values(env.runners)) {
		try {
			const ids = await fetchRunnerModelIds(runner);
			console.log(`  [${runner.id}] ${runner.baseUrl}`);
			if (ids.length === 0) {
				console.log('    (no models returned by GET /models)');
			} else {
				for (const id of ids) {
					console.log(`    - ${id}`);
				}
			}
		} catch (err) {
			console.log(
				`  [${runner.id}] ${runner.baseUrl} — UNREACHABLE (${err instanceof Error ? err.message : String(err)})`
			);
		}
		console.log('');
	}
}

function printHelp(): void {
	console.log(
		[
			'Usage: bun run eval -- [options]',
			'       bun run eval:decision -- [options]',
			'',
			'Common options:',
			'  -s, --suite <kind>           mcp-agent (default) | decision-model',
			'  -p, --profiles <ids|all>     Comma-separated profile IDs',
			'  -c, --cases <ids>            Comma-separated case IDs',
			'  -t, --tag <tags>             Filter by tag (mcp: read,timer,plan,safety | decision: decision-category,decision-router)',
			'  -l, --lang <it|en>           Prompt language (default: it)',
			'',
			'MCP Agent — Multi-Runner options (strictly sequential, 1 model in VRAM at a time):',
			'      --list-models            Query GET /models on every configured runner and exit',
			'  -r, --runner <id>            Single named runner from .env.eval (default: llama-cpp)',
			'      --runners <ids|all>      Comma-separated runners (e.g. llama-cpp,unsloth or all)',
			'      --targets <r:m,...>      Explicit runner:model pairs when model IDs differ across runners',
			'                               (e.g. llama-cpp:gemma-4-12b-it-Q4_K_M,unsloth:unsloth/gemma-4-12b-it)',
			'  -m, --models <ids|all>       Comma-separated model IDs or "all" to auto-discover via GET /models',
			'      --base-url <url>         Ad-hoc OpenAI-compatible base URL override',
			'      --api-key <key>          Ad-hoc Bearer API key for --base-url',
			'      --cooldown-ms <n>        Wait time in ms when switching runners (default: 1500)',
			'      --max-steps <n>          Override max tool-calling steps',
			'      --temperature <n>        Override sampling temperature (default: 0)',
			'      --thinking <on|off>      Override chat_template_kwargs.enable_thinking',
			'      --timeout-ms <n>         Per-case timeout in ms (default: 90000)',
			'      --retries <n>            Retries on transient runtime/timeout errors (default: 1)',
			'      --repeat <n>             Run each case N times and report pass-rate variance (default: 1)',
			'      --fail-under <0..100>    CI gate: exit with code 1 if overall pass rate is below <pct>%',
			'      --no-warmup              Skip VRAM pre-load warm-up before each target',
			'      --warmup-timeout-ms <n>  Timeout for model warm-up in ms (default: 180000)',
			'      --resume <json-path>     Resume an interrupted run, saving incrementally into that file',
			'      --retry-errors           With --resume, re-run cases that ended in runtime/timeout error',
			'',
			'Decision Model options:',
			'  -m, --models <id>            Decision model ID (default: DECISION_MODEL = gemini-decision-2)',
			'      --offline                Use static @demo fixture instead of live eval MCP server',
			'      --threshold <0..1>       Confidence gate threshold (default: 0.75)'
		].join('\n')
	);
}

async function main(): Promise<void> {
	const cli = parseCli();
	if (cli.help) {
		printHelp();
		return;
	}

	const env = loadEvalEnv();

	if (cli['list-models']) {
		await listAllRunnerModels(env);
		return;
	}

	const suite: EvalTargetKind = cli.suite === 'decision-model' ? 'decision-model' : 'mcp-agent';
	const lang: 'it' | 'en' = cli.lang === 'en' ? 'en' : 'it';
	const retries = cli.retries !== undefined ? Math.max(0, Number(cli.retries) || 0) : 1;
	const repeat = cli.repeat !== undefined ? Math.max(1, Math.floor(Number(cli.repeat) || 1)) : 1;
	const failUnder = cli['fail-under'] !== undefined ? Number(cli['fail-under']) : undefined;
	if (
		failUnder !== undefined &&
		(!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 100)
	) {
		throw new Error(
			`Invalid --fail-under value "${cli['fail-under']}". Expected a number in 0..100.`
		);
	}

	const resumed = cli.resume
		? loadResumeReport(cli.resume, { retryErrors: Boolean(cli['retry-errors']) })
		: null;
	if (resumed && resumed.report.kind && resumed.report.kind !== suite) {
		throw new Error(`Cannot resume a "${resumed.report.kind}" report with --suite ${suite}.`);
	}

	const timestamp = resumed?.report.timestamp ?? new Date().toISOString();
	const jsonPath = cli.resume
		? path.resolve(cli.resume)
		: buildReportJsonPath(env.evalDir, timestamp);
	const completedKeys = resumed?.completedKeys;

	let interrupted = false;
	const handleSignal = (sig: NodeJS.Signals) => {
		if (interrupted) {
			console.error(
				`\n[eval] Received second ${sig}; exiting immediately (checkpoint already saved at ${jsonPath}).`
			);
			process.exit(130);
		}
		interrupted = true;
		console.warn(
			`\n[eval] Received ${sig}; finishing current case and saving checkpoint to ${jsonPath}...`
		);
	};
	process.on('SIGINT', handleSignal);
	process.on('SIGTERM', handleSignal);

	let report: EvalSuiteReport;

	if (suite === 'decision-model') {
		const requestedModels = (cli.models || env.decisionModel)
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		if (requestedModels.length > 1) {
			console.warn(
				`[eval] Warning: decision-model suite evaluates one model per run; ignoring extra models: ${requestedModels.slice(1).join(', ')}`
			);
		}
		const model = requestedModels[0] || env.decisionModel;
		const profiles = resolveDecisionProfiles(cli.profiles || 'all');
		const cases = selectDecisionCases(cli.cases, cli.tag);
		const threshold = cli.threshold ? Number(cli.threshold) : 0.75;
		const offline = Boolean(cli.offline);

		report = {
			kind: 'decision-model',
			lang,
			status: 'in_progress',
			timestamp,
			llmBaseUrl: 'google-genai:decisions',
			runners: ['gemini-decisions'],
			mcpUrl: offline ? 'offline-fixture' : env.mcpUrl,
			models: [...new Set([...(resumed?.report.models ?? []), model])],
			profiles: [...new Set([...(resumed?.report.profiles ?? []), ...profiles.map((p) => p.id)])],
			records: [...(resumed?.report.records ?? [])]
		};
		writeReportAtomic(jsonPath, report);
		console.log(`[eval] Checkpoint file: ${jsonPath}`);

		try {
			await runDecisionModelSuite({
				env,
				model,
				profiles,
				cases,
				lang,
				offline,
				threshold,
				retries,
				repeat,
				completedKeys,
				shouldStop: () => interrupted,
				onRecord: (rec) => {
					upsertRecord(report.records, rec);
					writeReportAtomic(jsonPath, report);
				}
			});
			report.status = interrupted ? 'interrupted' : 'completed';
		} catch (err) {
			report.status = 'interrupted';
			writeReportAtomic(jsonPath, report);
			throw err;
		} finally {
			writeReportAtomic(jsonPath, report);
		}
	} else {
		const targets = await resolveMcpTargets(env, cli);
		const profiles = resolveProfiles(cli.profiles || 'full-concise,full-strict');
		const cases = selectMcpCases(cli.cases, cli.tag);
		const maxStepsOverride = cli['max-steps'] ? Number(cli['max-steps']) : undefined;
		const temperatureOverride = cli.temperature ? Number(cli.temperature) : undefined;
		const thinkingOverride =
			cli.thinking === 'on' ? true : cli.thinking === 'off' ? false : undefined;
		const timeoutMs = cli['timeout-ms'] ? Number(cli['timeout-ms']) : 90_000;
		const cooldownMs = cli['cooldown-ms'] ? Number(cli['cooldown-ms']) : 1500;
		const warmup = !cli['no-warmup'];
		const warmupTimeoutMs = cli['warmup-timeout-ms'] ? Number(cli['warmup-timeout-ms']) : 180_000;

		const uniqueRunners = [
			...new Set([...(resumed?.report.runners ?? []), ...targets.map((t) => t.runner)])
		];
		const uniqueModels = [
			...new Set([...(resumed?.report.models ?? []), ...targets.map((t) => t.model)])
		];
		const uniqueUrls = [...new Set(targets.map((t) => t.baseUrl))];
		const mergedTargets = [
			...(resumed?.report.targets ?? []),
			...targets.map((t) => ({ runner: t.runner, baseUrl: t.baseUrl, model: t.model }))
		].filter(
			(t, idx, arr) => arr.findIndex((o) => o.runner === t.runner && o.model === t.model) === idx
		);

		report = {
			kind: 'mcp-agent',
			lang,
			status: 'in_progress',
			timestamp,
			llmBaseUrl: uniqueUrls.join(' | '),
			runners: uniqueRunners,
			targets: mergedTargets,
			mcpUrl: env.mcpUrl,
			models: uniqueModels,
			profiles: [...new Set([...(resumed?.report.profiles ?? []), ...profiles.map((p) => p.id)])],
			records: [...(resumed?.report.records ?? [])]
		};
		writeReportAtomic(jsonPath, report);
		console.log(`[eval] Checkpoint file: ${jsonPath}`);

		try {
			await runMcpAgentSuite({
				env,
				targets,
				profiles,
				cases,
				lang,
				timeoutMs,
				cooldownMs,
				retries,
				repeat,
				warmup,
				warmupTimeoutMs,
				maxStepsOverride,
				temperatureOverride,
				thinkingOverride,
				completedKeys,
				shouldStop: () => interrupted,
				onRecord: (rec) => {
					upsertRecord(report.records, rec);
					writeReportAtomic(jsonPath, report);
				}
			});
			report.status = interrupted ? 'interrupted' : 'completed';
		} catch (err) {
			report.status = 'interrupted';
			writeReportAtomic(jsonPath, report);
			throw err;
		} finally {
			writeReportAtomic(jsonPath, report);
		}
	}

	process.off('SIGINT', handleSignal);
	process.off('SIGTERM', handleSignal);

	printTerminalSummary(report);
	console.log(`Saved JSON report (${report.status}): ${jsonPath}`);
	if (report.status === 'interrupted') {
		console.log(`Resume later with: bun run eval -- --resume ${jsonPath}`);
	}
	console.log(`Open multi-run dashboard: cd eval && bun run viewer`);

	if (failUnder !== undefined) {
		const total = report.records.length;
		const passed = report.records.filter((r) => r.passed).length;
		const pct = total > 0 ? Math.round((passed / total) * 1000) / 10 : 0;
		if (total === 0 || pct < failUnder) {
			console.error(
				`[eval] CI gate failed: overall pass rate ${pct}% (${passed}/${total}) is below --fail-under ${failUnder}%.`
			);
			process.exit(1);
		}
		console.log(
			`[eval] CI gate passed: overall pass rate ${pct}% (${passed}/${total}) >= ${failUnder}%.`
		);
	}
}

main().catch((err) => {
	console.error('[eval] Fatal error:', err instanceof Error ? err.message : err);
	process.exit(1);
});
