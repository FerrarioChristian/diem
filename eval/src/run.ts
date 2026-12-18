import { parseArgs } from 'node:util';
import { loadEvalEnv } from './env.js';
import { resolveProfiles } from './profiles.js';
import { EVAL_CASES } from './cases.js';
import { printTerminalSummary, saveJsonReport } from './report.js';
import { runMcpAgentSuite } from './runners/mcp-agent.js';
import { runDecisionModelSuite, selectDecisionCases } from './runners/decision-model.js';
import { resolveDecisionProfiles } from './decision/profiles.js';
import type { CaseTag, EvalCase, EvalSuiteReport, EvalTargetKind } from './types.js';

function parseCli() {
	const { values } = parseArgs({
		args: Bun.argv.slice(2),
		options: {
			suite: { type: 'string', short: 's' },
			profiles: { type: 'string', short: 'p' },
			models: { type: 'string', short: 'm' },
			'base-url': { type: 'string' },
			cases: { type: 'string', short: 'c' },
			tag: { type: 'string', short: 't' },
			'max-steps': { type: 'string' },
			temperature: { type: 'string' },
			thinking: { type: 'string' },
			lang: { type: 'string', short: 'l' },
			'timeout-ms': { type: 'string' },
			offline: { type: 'boolean' },
			threshold: { type: 'string' },
			help: { type: 'boolean', short: 'h' }
		}
	});
	return values;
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
			'MCP Agent options:',
			'  -m, --models <ids>           Comma-separated model IDs (default: LLM_MODEL from .env.eval)',
			'      --base-url <url>         OpenAI-compatible base URL (default: LLM_BASE_URL)',
			'      --max-steps <n>          Override max tool-calling steps',
			'      --temperature <n>        Override sampling temperature (default: 0)',
			'      --thinking <on|off>      Override chat_template_kwargs.enable_thinking',
			'      --timeout-ms <n>         Per-case timeout in ms (default: 90000)',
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
	const suite: EvalTargetKind =
		cli.suite === 'decision-model' ? 'decision-model' : 'mcp-agent';
	const lang: 'it' | 'en' = cli.lang === 'en' ? 'en' : 'it';

	let report: EvalSuiteReport;

	if (suite === 'decision-model') {
		const model = (cli.models || env.decisionModel).split(',')[0].trim();
		const profiles = resolveDecisionProfiles(cli.profiles || 'all');
		const cases = selectDecisionCases(cli.cases, cli.tag);
		const threshold = cli.threshold ? Number(cli.threshold) : 0.75;
		const offline = Boolean(cli.offline);

		const records = await runDecisionModelSuite({
			env,
			model,
			profiles,
			cases,
			lang,
			offline,
			threshold
		});

		report = {
			kind: 'decision-model',
			lang,
			timestamp: new Date().toISOString(),
			llmBaseUrl: 'google-genai:decisions',
			mcpUrl: offline ? 'offline-fixture' : env.mcpUrl,
			models: [model],
			profiles: profiles.map((p) => p.id),
			records
		};
	} else {
		const llmBaseUrl = cli['base-url'] || env.llmBaseUrl;
		const models = (cli.models || env.llmModel)
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		const profiles = resolveProfiles(cli.profiles || 'full-concise,full-strict');
		const cases = selectMcpCases(cli.cases, cli.tag);
		const maxStepsOverride = cli['max-steps'] ? Number(cli['max-steps']) : undefined;
		const temperatureOverride = cli.temperature ? Number(cli.temperature) : undefined;
		const thinkingOverride =
			cli.thinking === 'on' ? true : cli.thinking === 'off' ? false : undefined;
		const timeoutMs = cli['timeout-ms'] ? Number(cli['timeout-ms']) : 90_000;

		const records = await runMcpAgentSuite({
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
		});

		report = {
			kind: 'mcp-agent',
			lang,
			timestamp: new Date().toISOString(),
			llmBaseUrl,
			mcpUrl: env.mcpUrl,
			models,
			profiles: profiles.map((p) => p.id),
			records
		};
	}

	printTerminalSummary(report);
	const jsonPath = saveJsonReport(env.evalDir, report);
	console.log(`Saved JSON report: ${jsonPath}`);
	console.log(`Open multi-run dashboard: cd eval && bun run viewer`);
}

main().catch((err) => {
	console.error('[eval] Fatal error:', err instanceof Error ? err.message : err);
	process.exit(1);
});
