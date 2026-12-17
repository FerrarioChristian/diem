import { parseArgs } from 'node:util';
import { loadEvalEnv } from './env.js';
import { resolveProfiles } from './profiles.js';
import { EVAL_CASES } from './cases.js';
import { printTerminalSummary, saveJsonReport } from './report.js';
import { runMcpAgentSuite } from './runners/mcp-agent.js';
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
			help: { type: 'boolean', short: 'h' }
		}
	});
	return values;
}

function selectCases(caseFilter?: string, tagFilter?: string): EvalCase[] {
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
			'  -s, --suite <kind>           Eval suite: mcp-agent (default) | decision-model (coming soon)',
			'  -p, --profiles <ids|all>     Comma-separated profile IDs (default: full-concise,full-strict)',
			'  -m, --models <ids>           Comma-separated model IDs (default: LLM_MODEL from .env.eval)',
			'      --base-url <url>         OpenAI-compatible base URL (default: LLM_BASE_URL from .env.eval)',
			'  -c, --cases <ids>            Comma-separated case IDs',
			'  -t, --tag <tags>             Filter by tag: read,timer,plan,safety',
			'      --max-steps <n>          Override max tool-calling steps',
			'      --temperature <n>        Override sampling temperature (default: 0)',
			'      --thinking <on|off>      Override chat_template_kwargs.enable_thinking',
			'  -l, --lang <it|en>           Prompt language (default: it)',
			'      --timeout-ms <n>         Per-case timeout in ms (default: 90000)'
		].join('\n')
	);
}

async function main(): Promise<void> {
	const cli = parseCli();
	if (cli.help) {
		printHelp();
		return;
	}

	const suite: EvalTargetKind =
		cli.suite === 'decision-model' ? 'decision-model' : 'mcp-agent';
	if (suite === 'decision-model') {
		throw new Error(
			'The decision-model runner is not wired yet. Next step: add eval/src/runners/decision-model.ts.'
		);
	}

	const env = loadEvalEnv();
	const llmBaseUrl = cli['base-url'] || env.llmBaseUrl;
	const models = (cli.models || env.llmModel)
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	const profiles = resolveProfiles(cli.profiles || 'full-concise,full-strict');
	const cases = selectCases(cli.cases, cli.tag);
	const maxStepsOverride = cli['max-steps'] ? Number(cli['max-steps']) : undefined;
	const temperatureOverride = cli.temperature ? Number(cli.temperature) : undefined;
	const thinkingOverride =
		cli.thinking === 'on' ? true : cli.thinking === 'off' ? false : undefined;
	const lang: 'it' | 'en' = cli.lang === 'en' ? 'en' : 'it';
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

	const profilePrompts = Object.fromEntries(
		profiles.map((p) => [p.id, { promptFile: p.promptFile, systemPrompt: p.systemPrompt }])
	);

	const report: EvalSuiteReport = {
		kind: 'mcp-agent',
		lang,
		timestamp: new Date().toISOString(),
		llmBaseUrl,
		mcpUrl: env.mcpUrl,
		models,
		profiles: profiles.map((p) => p.id),
		profilePrompts,
		records
	};

	printTerminalSummary(report);
	const jsonPath = saveJsonReport(env.evalDir, report);
	console.log(`Saved JSON report: ${jsonPath}`);
	console.log(`Open multi-run dashboard: cd eval && bun run viewer`);
}

main().catch((err) => {
	console.error('[eval] Fatal error:', err instanceof Error ? err.message : err);
	process.exit(1);
});
