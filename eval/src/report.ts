import { loadModelCatalog } from './model-meta.js';
import type {
	CaseRunRecord,
	CaseTag,
	CheckResult,
	ContextBreakdown,
	EvalSuiteReport,
	ThinkingModeLabel,
	ToolCallTrace
} from './types.js';

export type {
	CaseRunRecord,
	CaseTag,
	CheckResult,
	ContextBreakdown,
	EvalSuiteReport,
	ThinkingModeLabel,
	ToolCallTrace
};

export interface TagBreakdown {
	passed: number;
	total: number;
}

export interface GroupSummary {
	key: string;
	runner: string;
	model: string;
	profileId: string;
	thinkingMode: ThinkingModeLabel;
	total: number;
	passed: number;
	warned: number;
	passRate: number;
	passRateStdDev?: number;
	repeatCount?: number;
	avgLatencyMs: number;
	p95LatencyMs: number;
	avgSteps: number;
	hallucinationCount: number;
	mcpErrors: number;
	runtimeErrors: number;
	timeoutErrors: number;
	totalInputTokens: number;
	totalOutputTokens: number;
	avgSystemTokens: number;
	avgToolsTokens: number;
	avgChatTokens: number;
	avgPeakContextTokens: number;
	contextLimit: number;
	decisionCoveragePct?: number;
	decisionDirectPrecisionPct?: number;
	avgDecisionMargin?: number;
	byTag: Record<CaseTag, TagBreakdown>;
}

const ALL_TAGS: CaseTag[] = ['read', 'timer', 'plan', 'safety'];

function computePercentile(values: number[], p: number): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
	return Math.round(sorted[Math.max(0, idx)]);
}

export function inferRecordRunner(rec: CaseRunRecord, report?: EvalSuiteReport): string {
	if (rec.runner) return rec.runner;
	if (report?.kind === 'decision-model' || rec.kind === 'decision-model') {
		return 'gemini-decisions';
	}
	if (report?.runners && report.runners.length === 1) {
		return report.runners[0];
	}
	const url = (rec.llmBaseUrl || report?.llmBaseUrl || '').toLowerCase();
	if (url.includes(':8888') || url.includes('unsloth')) return 'unsloth';
	if (url.includes(':11434') || url.includes('ollama')) return 'ollama';
	return 'llama-cpp';
}

export function summarizeReport(report: EvalSuiteReport): GroupSummary[] {
	const groups = new Map<string, CaseRunRecord[]>();
	for (const rec of report.records) {
		const runner = inferRecordRunner(rec, report);
		const key = `${runner}|||${rec.model}|||${rec.profileId}`;
		const list = groups.get(key) ?? [];
		list.push(rec);
		groups.set(key, list);
	}

	const summaries: GroupSummary[] = [];
	for (const [key, list] of groups.entries()) {
		const total = list.length;
		const passed = list.filter((r) => r.passed).length;
		const warned = list.filter((r) => r.outcome === 'warn').length;
		const latencies = list.map((r) => r.latencyMs);
		const avgLatencyMs = Math.round(latencies.reduce((acc, v) => acc + v, 0) / total);

		// When run with --repeat N (N > 1), compute pass-rate standard deviation across iterations.
		const iterMap = new Map<number, { passed: number; total: number }>();
		for (const rec of list) {
			const it = rec.iteration ?? 1;
			const cur = iterMap.get(it) ?? { passed: 0, total: 0 };
			cur.total++;
			if (rec.passed) cur.passed++;
			iterMap.set(it, cur);
		}
		let passRateStdDev: number | undefined;
		let repeatCount: number | undefined;
		if (iterMap.size > 1) {
			repeatCount = iterMap.size;
			const iterRates = [...iterMap.values()].map((v) => (v.passed / Math.max(1, v.total)) * 100);
			const mean = iterRates.reduce((a, b) => a + b, 0) / iterRates.length;
			const variance =
				iterRates.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / iterRates.length;
			passRateStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
		}
		const p95LatencyMs = computePercentile(latencies, 95);
		const avgSteps = Number((list.reduce((acc, r) => acc + r.steps, 0) / total).toFixed(2));
		const hallucinationCount = list.filter((r) => r.hallucinatedUuids.length > 0).length;
		const mcpErrors = list.reduce((acc, r) => acc + r.mcpErrorCount, 0);
		const timeoutErrors = list.filter((r) => r.errorKind === 'timeout').length;
		const runtimeErrors = list.filter((r) => Boolean(r.runtimeError)).length;
		const totalInputTokens = list.reduce((acc, r) => acc + r.inputTokens, 0);
		const totalOutputTokens = list.reduce((acc, r) => acc + r.outputTokens, 0);
		const withCtx = list.filter((r) => Boolean(r.contextBreakdown));
		const avgSystemTokens =
			withCtx.length > 0
				? Math.round(
						withCtx.reduce((acc, r) => acc + (r.contextBreakdown?.systemTokens ?? 0), 0) /
							withCtx.length
					)
				: 0;
		const avgToolsTokens =
			withCtx.length > 0
				? Math.round(
						withCtx.reduce((acc, r) => acc + (r.contextBreakdown?.toolsTokens ?? 0), 0) /
							withCtx.length
					)
				: 0;
		const avgChatTokens =
			withCtx.length > 0
				? Math.round(
						withCtx.reduce((acc, r) => acc + (r.contextBreakdown?.chatTokens ?? 0), 0) /
							withCtx.length
					)
				: 0;
		const avgPeakContextTokens =
			withCtx.length > 0
				? Math.round(
						withCtx.reduce((acc, r) => acc + (r.contextBreakdown?.peakContextTokens ?? 0), 0) /
							withCtx.length
					)
				: 0;
		const contextLimit = withCtx[0]?.contextBreakdown?.contextLimit ?? 16384;

		const byTag: Record<CaseTag, TagBreakdown> = {
			read: { passed: 0, total: 0 },
			timer: { passed: 0, total: 0 },
			plan: { passed: 0, total: 0 },
			safety: { passed: 0, total: 0 },
			'decision-category': { passed: 0, total: 0 },
			'decision-router': { passed: 0, total: 0 }
		};
		for (const r of list) {
			if (!byTag[r.tag]) continue;
			byTag[r.tag].total += 1;
			if (r.passed) byTag[r.tag].passed += 1;
		}

		const decisionRecords = list.filter((r) => Boolean(r.decision));
		let decisionCoveragePct: number | undefined;
		let decisionDirectPrecisionPct: number | undefined;
		let avgDecisionMargin: number | undefined;
		if (decisionRecords.length > 0) {
			const directActions = decisionRecords.filter(
				(r) => r.decision?.actionTaken === 'execute' || r.decision?.actionTaken === 'suggest'
			);
			const directPassed = directActions.filter((r) => r.passed).length;
			decisionCoveragePct = Math.round((directActions.length / decisionRecords.length) * 100);
			decisionDirectPrecisionPct =
				directActions.length > 0 ? Math.round((directPassed / directActions.length) * 100) : 100;
			const margins = decisionRecords.flatMap((r) =>
				(r.decision?.questions ?? []).map((q) => q.margin)
			);
			avgDecisionMargin =
				margins.length > 0
					? Number((margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(3))
					: 0;
		}

		summaries.push({
			key,
			runner: inferRecordRunner(list[0], report),
			model: list[0].model,
			profileId: list[0].profileId,
			thinkingMode: list[0].thinkingMode ?? 'default',
			total,
			passed,
			warned,
			passRate: Math.round((passed / total) * 100),
			passRateStdDev,
			repeatCount,
			avgLatencyMs,
			p95LatencyMs,
			avgSteps,
			hallucinationCount,
			mcpErrors,
			runtimeErrors,
			timeoutErrors,
			totalInputTokens,
			totalOutputTokens,
			avgSystemTokens,
			avgToolsTokens,
			avgChatTokens,
			avgPeakContextTokens,
			contextLimit,
			decisionCoveragePct,
			decisionDirectPrecisionPct,
			avgDecisionMargin,
			byTag
		});
	}
	return summaries;
}

export function printTerminalSummary(report: EvalSuiteReport): void {
	const summaries = summarizeReport(report);
	console.log('\n==================== EVAL SUMMARY ====================');
	if (report.kind === 'decision-model') {
		console.table(
			summaries.map((s) => ({
				Model: s.model,
				Profile: s.profileId,
				Score: `${s.passed}/${s.total} (${s.passRate}%)`,
				Warn: s.warned,
				Form: `${s.byTag['decision-category'].passed}/${s.byTag['decision-category'].total}`,
				Router: `${s.byTag['decision-router'].passed}/${s.byTag['decision-router'].total}`,
				'Direct Prec': `${s.decisionDirectPrecisionPct ?? 0}%`,
				Coverage: `${s.decisionCoveragePct ?? 0}%`,
				'Avg Margin': s.avgDecisionMargin ?? 0,
				'Avg ms': s.avgLatencyMs,
				'P95 ms': s.p95LatencyMs,
				'Input Tok': s.totalInputTokens
			}))
		);
		return;
	}
	const hasRepeat = summaries.some((s) => (s.repeatCount ?? 1) > 1);
	console.table(
		summaries.map((s) => ({
			Runner: s.runner,
			Model: s.model,
			Profile: s.profileId,
			Think: s.thinkingMode,
			Score: `${s.passed}/${s.total} (${s.passRate}%${hasRepeat && s.passRateStdDev !== undefined ? ` ±${s.passRateStdDev}%` : ''})`,
			Read: `${s.byTag.read.passed}/${s.byTag.read.total}`,
			Timer: `${s.byTag.timer.passed}/${s.byTag.timer.total}`,
			Plan: `${s.byTag.plan.passed}/${s.byTag.plan.total}`,
			Safety: `${s.byTag.safety.passed}/${s.byTag.safety.total}`,
			'Avg ms': s.avgLatencyMs,
			'P95 ms': s.p95LatencyMs,
			'Fake UUIDs': s.hallucinationCount,
			'MCP Errs': s.mcpErrors,
			Timeouts: s.timeoutErrors
		}))
	);
}

function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function safeJsonForScript(data: unknown): string {
	return JSON.stringify(data).replaceAll('</', '<\\/');
}

export function buildHtmlReport(report: EvalSuiteReport): string {
	const summaries = summarizeReport(report);
	const uniqueCases: Array<{ caseId: string; tag: CaseTag; prompt: string }> = [];
	const seenCaseIds = new Set<string>();
	for (const rec of report.records) {
		if (!seenCaseIds.has(rec.caseId)) {
			seenCaseIds.add(rec.caseId);
			uniqueCases.push({ caseId: rec.caseId, tag: rec.tag, prompt: rec.prompt });
		}
	}

	const payload = {
		meta: {
			kind: report.kind ?? 'mcp-agent',
			timestamp: report.timestamp,
			llmBaseUrl: report.llmBaseUrl,
			mcpUrl: report.mcpUrl,
			models: report.models,
			profiles: report.profiles,
			tags: ALL_TAGS,
			modelCatalog: loadModelCatalog()
		},
		summaries,
		uniqueCases,
		records: report.records.map((r, index) => ({ ...r, index }))
	};

	return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TimeTrack MCP Eval Dashboard — ${escapeHtml(report.timestamp)}</title>
<style>
	:root {
		color-scheme: light dark;
		--bg: #0c0e13;
		--surface: #141821;
		--surface-2: #1b202d;
		--border: #272e3f;
		--text: #e8ecf4;
		--muted: #8f9bb3;
		--accent: #5b8cff;
		--ok: #1f9d63;
		--ok-soft: rgba(31, 157, 99, 0.16);
		--warn: #d4901f;
		--warn-soft: rgba(212, 144, 31, 0.18);
		--fail: #df4b4b;
		--fail-soft: rgba(223, 75, 75, 0.16);
	}
	@media (prefers-color-scheme: light) {
		:root {
			--bg: #f5f7fb;
			--surface: #ffffff;
			--surface-2: #f0f3f9;
			--border: #dfe5f0;
			--text: #161b26;
			--muted: #5d687e;
			--accent: #2f66f3;
			--ok-soft: rgba(31, 157, 99, 0.12);
			--warn-soft: rgba(212, 144, 31, 0.15);
			--fail-soft: rgba(223, 75, 75, 0.12);
		}
	}
	* { box-sizing: border-box; }
	body {
		font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
		background: var(--bg);
		color: var(--text);
		margin: 0;
		padding: 24px 20px 64px;
		line-height: 1.45;
	}
	.wrap { max-width: 1320px; margin: 0 auto; }
	header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
	h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: -0.02em; }
	h2 { margin: 28px 0 12px; font-size: 16px; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
	h4 { margin: 14px 0 6px; font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
	.meta { color: var(--muted); font-size: 13px; display: flex; gap: 14px; flex-wrap: wrap; }
	code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }

	.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 20px; }
	.kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
	.kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 6px; }
	.kpi-val { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
	.kpi-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }

	.panel { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
	.scroll-x { overflow-x: auto; }

	table { width: 100%; border-collapse: collapse; font-size: 13px; }
	th, td { padding: 10px 12px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
	th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: var(--surface-2); user-select: none; }
	th.sortable { cursor: pointer; }
	th.sortable:hover { color: var(--text); }
	th.sort-asc::after { content: ' ▲'; color: var(--accent); }
	th.sort-desc::after { content: ' ▼'; color: var(--accent); }
	tbody tr.row-clickable { cursor: pointer; }
	tbody tr.row-clickable:hover { background: var(--surface-2); }
	tbody tr.row-selected { outline: 1px solid var(--accent); background: rgba(91, 140, 255, 0.08); }

	.bar-cell { display: flex; align-items: center; gap: 8px; min-width: 150px; }
	.bar-track { flex: 1; height: 7px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
	.bar-fill { height: 100%; border-radius: 999px; }
	.bar-fill.ok { background: var(--ok); }
	.bar-fill.warn { background: var(--warn); }
	.bar-fill.fail { background: var(--fail); }

	.badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
	.badge.ok { background: var(--ok-soft); color: var(--ok); }
	.badge.warn { background: var(--warn-soft); color: var(--warn); }
	.badge.fail { background: var(--fail-soft); color: var(--fail); }
	.badge.neutral { background: var(--surface-2); color: var(--muted); border: 1px solid var(--border); }

	.mini-tag { font-size: 11px; padding: 1px 6px; border-radius: 4px; font-variant-numeric: tabular-nums; }
	.mini-tag.ok { background: var(--ok-soft); color: var(--ok); }
	.mini-tag.warn { background: var(--warn-soft); color: var(--warn); }
	.mini-tag.fail { background: var(--fail-soft); color: var(--fail); }
	.mini-tag.na { color: var(--muted); }

	/* Head-to-head comparison grid */
	.matrix-cell { cursor: pointer; text-align: center; transition: transform 0.08s ease; }
	.matrix-cell:hover { filter: brightness(1.15); }
	.cell-box { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; padding: 5px 8px; border-radius: 7px; min-width: 82px; font-size: 11px; font-variant-numeric: tabular-nums; }
	.cell-box.pass { background: var(--ok-soft); color: var(--ok); border: 1px solid rgba(31, 157, 99, 0.35); }
	.cell-box.fail { background: var(--fail-soft); color: var(--fail); border: 1px solid rgba(223, 75, 75, 0.35); }
	.cell-box.na { background: transparent; color: var(--muted); border: 1px dashed var(--border); }
	.cell-sub { font-size: 10px; opacity: 0.85; }
	.cell-flags { display: flex; gap: 3px; }
	.flag-pill { font-size: 9px; padding: 0 4px; border-radius: 3px; background: var(--fail); color: #fff; font-weight: 700; }

	/* Visual benchmark charts */
	.charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 14px; }
	.chart-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; position: relative; }
	.chart-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
	.chart-head h4 { margin: 0; }
	.chart-toggle { display: inline-flex; gap: 4px; background: var(--surface-2); padding: 2px; border-radius: 7px; border: 1px solid var(--border); }
	.chart-toggle button { border: none; background: transparent; padding: 3px 8px; font-size: 11px; border-radius: 5px; color: var(--muted); }
	.chart-toggle button.active { background: var(--accent); color: #fff; }
	.svg-wrap { width: 100%; overflow: visible; }
	svg.bench-svg { width: 100%; height: auto; display: block; overflow: visible; }
	.chart-legend { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; font-size: 11px; color: var(--muted); }
	.legend-item { display: inline-flex; align-items: center; gap: 5px; }
	.legend-dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; }
	.scatter-pt { cursor: pointer; transition: r 0.12s ease, opacity 0.12s ease; }
	.scatter-pt:hover { stroke: var(--text); stroke-width: 2.5px; }
	.chart-tooltip {
		position: fixed;
		pointer-events: none;
		z-index: 9999;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 8px;
		padding: 9px 11px;
		font-size: 12px;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
		max-width: 290px;
		display: none;
	}
	.chart-row { display: grid; grid-template-columns: 170px 1fr 92px; align-items: center; gap: 10px; margin-bottom: 9px; font-size: 12px; }
	.chart-row:last-child { margin-bottom: 0; }
	.chart-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chart-val { text-align: right; font-variant-numeric: tabular-nums; color: var(--muted); }
	.cat-grid { display: grid; gap: 10px; }
	.cat-row { display: grid; grid-template-columns: 165px 1fr; gap: 10px; align-items: center; font-size: 12px; }
	.cat-bars { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
	.cat-mini { background: var(--surface-2); border-radius: 6px; padding: 4px 6px; border: 1px solid var(--border); }
	.cat-mini-top { display: flex; justify-content: space-between; font-size: 10px; color: var(--muted); margin-bottom: 3px; font-variant-numeric: tabular-nums; }
	.cat-mini-track { height: 5px; border-radius: 999px; background: var(--bg); overflow: hidden; }
	.cat-mini-fill { height: 100%; border-radius: 999px; }
	.ctx-stack { display: flex; height: 10px; border-radius: 999px; overflow: hidden; background: var(--surface-2); border: 1px solid var(--border); }
	.ctx-seg-sys { background: #a855f7; }
	.ctx-seg-tools { background: #5b8cff; }
	.ctx-seg-chat { background: #1f9d63; }

	/* Controls & Trace Explorer */
	.toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
	select, input[type="search"], button {
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 6px;
		padding: 6px 10px;
		font-size: 12px;
	}
	input[type="search"] { min-width: 210px; flex: 1; }
	button { cursor: pointer; font-weight: 500; }
	button:hover { border-color: var(--accent); }
	.count-pill { margin-left: auto; font-size: 12px; color: var(--muted); }

	.trace-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 10px; }
	.trace-card.highlight { outline: 2px solid var(--accent); }
	.trace-card > summary { cursor: pointer; padding: 11px 14px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; list-style: none; }
	.trace-card > summary::-webkit-details-marker { display: none; }
	.trace-body { padding: 4px 14px 14px; border-top: 1px solid var(--border); }
	.prompt-box { background: var(--surface-2); border-radius: 8px; padding: 10px 12px; font-size: 13px; margin: 10px 0; }
	.checks-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 5px; font-size: 12px; }
	.checks-list li { padding: 6px 10px; border-radius: 6px; background: var(--surface-2); }
	.checks-list li.ok { border-left: 3px solid var(--ok); }
	.checks-list li.fail { border-left: 3px solid var(--fail); }

	.tool-step { border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; margin-bottom: 8px; background: var(--surface-2); }
	.tool-step.err { border-color: var(--fail); }
	.tool-step-head { display: flex; align-items: center; gap: 8px; font-size: 12px; margin-bottom: 6px; flex-wrap: wrap; }
	pre.code { background: var(--bg); border: 1px solid var(--border); padding: 8px 10px; border-radius: 6px; overflow-x: auto; font-size: 11.5px; margin: 4px 0; white-space: pre-wrap; word-break: break-word; max-height: 280px; }
	details.sub-details { margin-top: 8px; }
	details.sub-details summary { cursor: pointer; font-size: 12px; color: var(--muted); }
	.muted { color: var(--muted); font-size: 12px; }
</style>
</head>
<body>
<div class="wrap">
	<header>
		<div>
			<h1>TimeTrack MCP Eval Dashboard</h1>
			<div class="meta">
				<span>Run: <code id="meta-ts"></code></span>
				<span>LLM: <code id="meta-llm"></code></span>
				<span>MCP: <code id="meta-mcp"></code></span>
			</div>
		</div>
		<button id="btn-reset-all" type="button">Reset filtri</button>
	</header>

	<section class="kpi-grid" id="kpi-grid"></section>

	<h2>1. Leaderboard Comparativa <span class="muted">(clicca un'intestazione per ordinare · clicca una riga per filtrare i trace)</span></h2>
	<div class="panel scroll-x">
		<table id="leaderboard-table">
			<thead>
				${
					report.kind === 'decision-model'
						? `<tr>
					<th class="sortable" data-sort="model">Model</th>
					<th class="sortable" data-sort="profileId">Profile</th>
					<th class="sortable" data-sort="passRate">Score</th>
					<th class="sortable" data-sort="warned">Warn</th>
					<th>Form</th>
					<th>Router</th>
					<th class="sortable" data-sort="decisionDirectPrecisionPct">Direct Prec</th>
					<th class="sortable" data-sort="decisionCoveragePct">Coverage</th>
					<th class="sortable" data-sort="avgDecisionMargin">Avg Margin</th>
					<th class="sortable" data-sort="avgLatencyMs">Avg ms</th>
					<th class="sortable" data-sort="p95LatencyMs">P95 ms</th>
					<th class="sortable" data-sort="totalInputTokens">Input Tok</th>
				</tr>`
						: `<tr>
					<th class="sortable" data-sort="model">Model</th>
					<th class="sortable" data-sort="profileId">Profile</th>
					<th class="sortable" data-sort="thinkingMode">Think</th>
					<th class="sortable" data-sort="passRate">Score</th>
					<th>Read</th>
					<th>Timer</th>
					<th>Plan</th>
					<th>Safety</th>
					<th class="sortable" data-sort="avgLatencyMs">Avg ms</th>
					<th class="sortable" data-sort="p95LatencyMs">P95 ms</th>
					<th class="sortable" data-sort="avgSteps">Steps</th>
					<th class="sortable" data-sort="hallucinationCount">Fake UUIDs</th>
					<th class="sortable" data-sort="mcpErrors">MCP Errs</th>
					<th class="sortable" data-sort="totalOutputTokens">In / Out Tok</th>
				</tr>`
				}
			</thead>
			<tbody id="leaderboard-body"></tbody>
		</table>
	</div>

	<h2>2. Confronto Visivo & Benchmark Charts <span class="muted">(passa il mouse sui punti per i dettagli · clicca un punto per filtrare)</span></h2>
	<div class="charts-grid" id="charts-grid"></div>
	<div class="chart-tooltip" id="chart-tooltip"></div>

	<h2>3. Matrice Caso × Configurazione <span class="muted">(clicca una cella per aprire subito quel trace)</span></h2>
	<div class="panel scroll-x">
		<table id="matrix-table"></table>
	</div>

	<h2>4. Trace Explorer</h2>
	<div class="toolbar">
		<select id="f-status">
			<option value="all">Tutti gli stati</option>
			<option value="fail">Solo FAIL</option>
			<option value="pass">Solo PASS</option>
		</select>
		<select id="f-tag">
			<option value="all">Tutti i tag</option>
			<option value="read">read</option>
			<option value="timer">timer</option>
			<option value="plan">plan</option>
			<option value="safety">safety</option>
		</select>
		<select id="f-model"><option value="all">Tutti i modelli</option></select>
		<select id="f-profile"><option value="all">Tutti i profili</option></select>
		<select id="f-issue">
			<option value="all">Tutti i segnali</option>
			<option value="uuid">Con Fake UUID</option>
			<option value="mcp">Con MCP Error</option>
			<option value="runtime">Con Runtime Error</option>
		</select>
		<select id="f-sort">
			<option value="default">Ordine esecuzione</option>
			<option value="fail-first">FAIL prima</option>
			<option value="slowest">Più lenti prima</option>
			<option value="fastest">Più veloci prima</option>
			<option value="steps">Più step prima</option>
			<option value="case">Case ID (A-Z)</option>
		</select>
		<input id="f-search" type="search" placeholder="Cerca case, prompt, tool, errore..." />
		<button id="btn-expand" type="button">Espandi visibili</button>
		<button id="btn-collapse" type="button">Chiudi tutti</button>
		<span class="count-pill" id="trace-count"></span>
	</div>
	<div id="trace-list"></div>
</div>

<script>
const DATA = ${safeJsonForScript(payload)};

const esc = (s) => String(s ?? '')
	.replaceAll('&', '&amp;')
	.replaceAll('<', '&lt;')
	.replaceAll('>', '&gt;')
	.replaceAll('"', '&quot;')
	.replaceAll("'", '&#39;');

const rateClass = (pct) => (pct >= 90 ? 'ok' : pct >= 65 ? 'warn' : 'fail');
const tagClass = (b) => {
	if (!b || b.total === 0) return 'na';
	if (b.passed === b.total) return 'ok';
	return b.passed === 0 ? 'fail' : 'warn';
};

document.getElementById('meta-ts').textContent = DATA.meta.timestamp;
document.getElementById('meta-llm').textContent = DATA.meta.llmBaseUrl;
document.getElementById('meta-mcp').textContent = DATA.meta.mcpUrl;

// Populate dropdowns
const modelSel = document.getElementById('f-model');
DATA.meta.models.forEach((m) => {
	const opt = document.createElement('option');
	opt.value = m; opt.textContent = m;
	modelSel.appendChild(opt);
});
const profileSel = document.getElementById('f-profile');
DATA.meta.profiles.forEach((p) => {
	const opt = document.createElement('option');
	opt.value = p; opt.textContent = p;
	profileSel.appendChild(opt);
});

// KPI cards
function renderKpis() {
	const summaries = DATA.summaries;
	const best = [...summaries].sort((a, b) => (b.passRate - a.passRate) || (a.avgLatencyMs - b.avgLatencyMs))[0];
	const fastest = [...summaries].sort((a, b) => a.avgLatencyMs - b.avgLatencyMs)[0];
	const totalRuns = DATA.records.length;
	const totalPassed = DATA.records.filter((r) => r.passed).length;
	const totalUuids = DATA.records.filter((r) => r.hallucinatedUuids.length > 0).length;
	const totalMcpErrs = DATA.records.reduce((a, r) => a + r.mcpErrorCount, 0);

	document.getElementById('kpi-grid').innerHTML = [
		{
			label: 'Miglior Configurazione',
			val: best ? \`\${best.model} · \${best.profileId}\` : '—',
			sub: best ? \`Score \${best.passed}/\${best.total} (\${best.passRate}%) · \${best.avgLatencyMs} ms avg\` : ''
		},
		{
			label: 'Più Veloce',
			val: fastest ? \`\${fastest.avgLatencyMs} ms\` : '—',
			sub: fastest ? \`\${fastest.model} · \${fastest.profileId} (\${fastest.passRate}%)\` : ''
		},
		{
			label: 'Esito Complessivo Suite',
			val: \`\${totalPassed} / \${totalRuns} PASS\`,
			sub: \`\${summaries.length} configurazioni × \${DATA.uniqueCases.length} casi\`
		},
		{
			label: 'Allucinazioni & Errori MCP',
			val: \`\${totalUuids} Fake UUID · \${totalMcpErrs} Err\`,
			sub: 'Casi con UUID inventati / errori tool totali'
		}
	].map((k) => \`
		<div class="kpi">
			<div class="kpi-label">\${esc(k.label)}</div>
			<div class="kpi-val">\${esc(k.val)}</div>
			<div class="kpi-sub">\${esc(k.sub)}</div>
		</div>\`).join('');
}

// Sortable leaderboard
let lbSort = { key: 'passRate', dir: 'desc' };
let selectedConfigKey = null;

function renderLeaderboard() {
	const sorted = [...DATA.summaries].sort((a, b) => {
		const av = a[lbSort.key];
		const bv = b[lbSort.key];
		let cmp = typeof av === 'number' && typeof bv === 'number'
			? av - bv
			: String(av).localeCompare(String(bv));
		if (cmp === 0) cmp = a.avgLatencyMs - b.avgLatencyMs;
		return lbSort.dir === 'asc' ? cmp : -cmp;
	});

	document.querySelectorAll('#leaderboard-table th.sortable').forEach((th) => {
		th.classList.remove('sort-asc', 'sort-desc');
		if (th.dataset.sort === lbSort.key) {
			th.classList.add(lbSort.dir === 'asc' ? 'sort-asc' : 'sort-desc');
		}
	});

	const tbody = document.getElementById('leaderboard-body');
	const isDecision = DATA.meta.kind === 'decision-model';
	tbody.innerHTML = sorted.map((s) => {
		const stdSuffix = s.passRateStdDev !== undefined ? \` ±\${s.passRateStdDev}%\` : '';
		if (isDecision) {
			const formB = s.byTag['decision-category'];
			const routerB = s.byTag['decision-router'];
			return \`
		<tr class="row-clickable \${selectedConfigKey === s.key ? 'row-selected' : ''}" data-model="\${esc(s.model)}" data-profile="\${esc(s.profileId)}" data-key="\${esc(s.key)}">
			<td><code>\${esc(s.model)}</code></td>
			<td><code>\${esc(s.profileId)}</code></td>
			<td>
				<div class="bar-cell">
					<span class="badge \${rateClass(s.passRate)}">\${s.passed}/\${s.total} (\${s.passRate}%\${stdSuffix})</span>
					<div class="bar-track"><div class="bar-fill \${rateClass(s.passRate)}" style="width:\${s.passRate}%"></div></div>
				</div>
			</td>
			<td><span class="badge \${s.warned > 0 ? 'warn' : 'ok'}">\${s.warned}</span></td>
			<td><span class="mini-tag \${tagClass(formB)}">\${formB && formB.total > 0 ? \`\${formB.passed}/\${formB.total}\` : '—'}</span></td>
			<td><span class="mini-tag \${tagClass(routerB)}">\${routerB && routerB.total > 0 ? \`\${routerB.passed}/\${routerB.total}\` : '—'}</span></td>
			<td><span class="badge \${rateClass(s.decisionDirectPrecisionPct ?? 0)}">\${s.decisionDirectPrecisionPct ?? 0}%</span></td>
			<td>\${s.decisionCoveragePct ?? 0}%</td>
			<td class="muted">\${s.avgDecisionMargin ?? 0}</td>
			<td>\${s.avgLatencyMs} ms</td>
			<td>\${s.p95LatencyMs} ms</td>
			<td class="muted">\${s.totalInputTokens.toLocaleString()}</td>
		</tr>\`;
		}
		return \`
		<tr class="row-clickable \${selectedConfigKey === s.key ? 'row-selected' : ''}" data-model="\${esc(s.model)}" data-profile="\${esc(s.profileId)}" data-key="\${esc(s.key)}">
			<td><code>\${esc(s.model)}</code></td>
			<td><code>\${esc(s.profileId)}</code></td>
			<td><span class="badge neutral">\${esc(s.thinkingMode)}</span></td>
			<td>
				<div class="bar-cell">
					<span class="badge \${rateClass(s.passRate)}">\${s.passed}/\${s.total} (\${s.passRate}%\${stdSuffix})</span>
					<div class="bar-track"><div class="bar-fill \${rateClass(s.passRate)}" style="width:\${s.passRate}%"></div></div>
				</div>
			</td>
			\${DATA.meta.tags.map((t) => {
				const b = s.byTag[t];
				const txt = b && b.total > 0 ? \`\${b.passed}/\${b.total}\` : '—';
				return \`<td><span class="mini-tag \${tagClass(b)}">\${txt}</span></td>\`;
			}).join('')}
			<td>\${s.avgLatencyMs} ms</td>
			<td>\${s.p95LatencyMs} ms</td>
			<td>\${s.avgSteps}</td>
			<td><span class="badge \${s.hallucinationCount === 0 ? 'ok' : 'fail'}">\${s.hallucinationCount}</span></td>
			<td><span class="badge \${s.mcpErrors === 0 ? 'ok' : 'warn'}">\${s.mcpErrors}</span></td>
			<td class="muted">\${s.totalInputTokens.toLocaleString()} / \${s.totalOutputTokens.toLocaleString()}</td>
		</tr>\`;
	}).join('');

	tbody.querySelectorAll('tr').forEach((tr) => {
		tr.addEventListener('click', () => {
			if (selectedConfigKey === tr.dataset.key) {
				selectedConfigKey = null;
				modelSel.value = 'all';
				profileSel.value = 'all';
			} else {
				selectedConfigKey = tr.dataset.key;
				modelSel.value = tr.dataset.model;
				profileSel.value = tr.dataset.profile;
			}
			renderLeaderboard();
			renderCharts();
			renderTraces();
		});
	});
}

document.querySelectorAll('#leaderboard-table th.sortable').forEach((th) => {
	th.addEventListener('click', () => {
		const key = th.dataset.sort;
		if (lbSort.key === key) {
			lbSort.dir = lbSort.dir === 'asc' ? 'desc' : 'asc';
		} else {
			lbSort.key = key;
			lbSort.dir = ['avgLatencyMs', 'p95LatencyMs', 'hallucinationCount', 'mcpErrors', 'avgSteps'].includes(key) ? 'asc' : 'desc';
		}
		renderLeaderboard();
	});
});

// Visual benchmark charts (Pareto scatter + Category breakdown + Token efficiency)
let latencyMetric = 'avgLatencyMs';

function inferModelParamsB(model) {
	const s = String(model || '').toLowerCase();
	const entry = DATA.meta.modelCatalog?.[s];
	if (entry && entry.paramsB > 0) return entry.paramsB;
	const m = s.match(/(?:^|[-_/])e?(\\d+(?:\\.\\d+)?)b(?:[-_.:]|$)/i);
	if (m) return Number(m[1]);
	return null;
}

function getModelFamily(model) {
	const s = String(model || '').toLowerCase();
	const entry = DATA.meta.modelCatalog?.[s];
	if (entry && entry.family) return entry.family;
	if (s.includes('qwen4') || s.includes('qwen-4')) return 'Qwen 4';
	if (s.includes('qwen3.5')) return 'Qwen 3.5';
	if (s.includes('qwen3')) return 'Qwen 3';
	if (s.includes('qwen2.5')) return 'Qwen 2.5';
	if (s.includes('gemma4') || s.includes('gemma-4')) return 'Gemma 4';
	if (s.includes('granite')) return 'Granite';
	if (s.includes('ministral') || s.includes('mistral')) return 'Mistral';
	if (s.includes('llama')) return 'Llama';
	if (s.includes('lfm')) return 'LFM';
	return 'Altro';
}

const FAMILY_COLORS = {
	'Qwen 3.5': '#5b8cff',
	'Gemma 4': '#1f9d63',
	'Qwen 3': '#a855f7',
	'Qwen 2.5': '#d4901f',
	'Granite': '#06b6d4',
	'LFM': '#ec4899',
	'Altro': '#8f9bb3'
};

function computeParetoFrontier(points) {
	// Minimize x, maximize y
	const sorted = [...points].sort((a, b) => (a.x - b.x) || (b.y - a.y));
	const frontier = [];
	let bestY = -Infinity;
	for (const pt of sorted) {
		if (pt.y > bestY) {
			frontier.push(pt);
			bestY = pt.y;
		}
	}
	return frontier;
}

function buildScatterSvg(opts) {
	const { points, xLabel, xFormat, xMin, xMax, svgId } = opts;
	const W = 580;
	const H = 310;
	const pad = { top: 20, right: 24, bottom: 42, left: 48 };
	const pw = W - pad.left - pad.right;
	const ph = H - pad.top - pad.bottom;

	const safeXMin = xMin;
	const safeXMax = xMax > xMin ? xMax : xMin + 1;
	const sx = (v) => pad.left + ((v - safeXMin) / (safeXMax - safeXMin)) * pw;
	const sy = (v) => pad.top + ph - (Math.max(0, Math.min(100, v)) / 100) * ph;

	// Gridlines Y (0..100 step 25)
	const yTicks = [0, 25, 50, 75, 100];
	const yGrid = yTicks.map((t) => {
		const y = sy(t);
		return \`
			<line x1="\${pad.left}" y1="\${y}" x2="\${W - pad.right}" y2="\${y}" stroke="var(--border)" stroke-dasharray="\${t === 0 ? '' : '3 3'}" />
			<text x="\${pad.left - 8}" y="\${y + 4}" text-anchor="end" font-size="10.5" fill="var(--muted)">\${t}%</text>\`;
	}).join('');

	// Gridlines X (5 ticks)
	const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => safeXMin + f * (safeXMax - safeXMin));
	const xGrid = xTicks.map((t) => {
		const x = sx(t);
		return \`
			<line x1="\${x}" y1="\${pad.top}" x2="\${x}" y2="\${pad.top + ph}" stroke="var(--border)" stroke-dasharray="3 3" />
			<text x="\${x}" y="\${pad.top + ph + 16}" text-anchor="middle" font-size="10.5" fill="var(--muted)">\${esc(xFormat(t))}</text>\`;
	}).join('');

	// Sweet spot zone (>= 90% accuracy, left half of X)
	const sweetW = pw * 0.5;
	const sweetH = sy(90) - pad.top;
	const sweetZone = \`
		<rect x="\${pad.left}" y="\${pad.top}" width="\${sweetW}" height="\${sweetH}" fill="var(--ok)" opacity="0.06" rx="4" />
		<text x="\${pad.left + 6}" y="\${pad.top + 13}" font-size="9.5" fill="var(--ok)" opacity="0.85">Zona Ideale (≥90%)</text>\`;

	// Pareto frontier line
	const frontier = computeParetoFrontier(points);
	const paretoPath = frontier.length >= 2
		? \`<polyline fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.75" points="\${frontier.map((p) => \`\${sx(p.x).toFixed(1)},\${sy(p.y).toFixed(1)}\`).join(' ')}" />\`
		: '';

	// Points
	const dots = points.map((p) => {
		const cx = sx(p.x);
		const cy = sy(p.y);
		const isSelected = selectedConfigKey === p.summary.key;
		const r = p.paramsB ? Math.max(5.5, Math.min(12.5, 4.5 + Math.sqrt(p.paramsB) * 2.1)) : 7;
		const color = FAMILY_COLORS[p.family] || FAMILY_COLORS['Altro'];
		const shortLbl = \`\${p.summary.model} (\${p.summary.profileId.replace('full-', '')})\`;
		const labelAnchor = cx > W - 135 ? 'end' : 'start';
		const labelDx = cx > W - 135 ? -(r + 4) : (r + 4);
		const labelDy = cy < pad.top + 22 ? 12 : -4;
		return \`
			<g>
				<circle class="scatter-pt" data-key="\${esc(p.summary.key)}" data-model="\${esc(p.summary.model)}" data-profile="\${esc(p.summary.profileId)}"
					cx="\${cx.toFixed(1)}" cy="\${cy.toFixed(1)}" r="\${r.toFixed(1)}"
					fill="\${color}" fill-opacity="0.85" stroke="\${isSelected ? 'var(--text)' : 'var(--surface)'}" stroke-width="\${isSelected ? 2.5 : 1.5}" />
				<text x="\${(cx + labelDx).toFixed(1)}" y="\${(cy + labelDy).toFixed(1)}" text-anchor="\${labelAnchor}" font-size="9.5" fill="var(--muted)" style="pointer-events:none">\${esc(shortLbl)}</text>
			</g>\`;
	}).join('');

	return \`
		<svg id="\${svgId}" class="bench-svg" viewBox="0 0 \${W} \${H}" role="img">
			\${sweetZone}
			\${yGrid}
			\${xGrid}
			\${paretoPath}
			<line x1="\${pad.left}" y1="\${pad.top}" x2="\${pad.left}" y2="\${pad.top + ph}" stroke="var(--muted)" stroke-opacity="0.45" />
			<line x1="\${pad.left}" y1="\${pad.top + ph}" x2="\${W - pad.right}" y2="\${pad.top + ph}" stroke="var(--muted)" stroke-opacity="0.45" />
			<text x="\${pad.left + pw / 2}" y="\${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">\${esc(xLabel)}</text>
			<text x="14" y="\${pad.top + ph / 2}" text-anchor="middle" font-size="11" fill="var(--muted)" transform="rotate(-90 14 \${pad.top + ph / 2})">Accuratezza (%)</text>
			\${dots}
		</svg>\`;
}

function attachScatterInteractions(container) {
	const tip = document.getElementById('chart-tooltip');
	const byKey = new Map(DATA.summaries.map((s) => [s.key, s]));

	container.querySelectorAll('.scatter-pt').forEach((pt) => {
		pt.addEventListener('mouseenter', (ev) => {
			const s = byKey.get(pt.dataset.key);
			if (!s) return;
			const paramsB = inferModelParamsB(s.model);
			const avgOutTok = Math.round(s.totalOutputTokens / Math.max(1, s.total));
			tip.innerHTML = \`
				<div style="font-weight:700; margin-bottom:4px"><code>\${esc(s.model)}</code> · \${esc(s.profileId)}</div>
				<div>Score: <strong>\${s.passed}/\${s.total} (\${s.passRate}%)</strong> · Think: <code>\${esc(s.thinkingMode)}</code></div>
				<div>Latenza: <strong>\${s.avgLatencyMs} ms</strong> avg · \${s.p95LatencyMs} ms P95</div>
				<div>Peso stimato: <strong>\${paramsB ? paramsB + 'B' : 'N/D'}</strong> · Output: ~\${avgOutTok} tok/caso</div>
				<div>Fake UUID: <strong>\${s.hallucinationCount}</strong> · MCP Err: <strong>\${s.mcpErrors}</strong></div>
			\`;
			tip.style.display = 'block';
			tip.style.left = \`\${Math.min(window.innerWidth - 310, ev.clientX + 14)}px\`;
			tip.style.top = \`\${Math.max(10, ev.clientY - 12)}px\`;
		});
		pt.addEventListener('mousemove', (ev) => {
			tip.style.left = \`\${Math.min(window.innerWidth - 310, ev.clientX + 14)}px\`;
			tip.style.top = \`\${Math.max(10, ev.clientY - 12)}px\`;
		});
		pt.addEventListener('mouseleave', () => {
			tip.style.display = 'none';
		});
		pt.addEventListener('click', () => {
			tip.style.display = 'none';
			if (selectedConfigKey === pt.dataset.key) {
				selectedConfigKey = null;
				modelSel.value = 'all';
				profileSel.value = 'all';
			} else {
				selectedConfigKey = pt.dataset.key;
				modelSel.value = pt.dataset.model;
				profileSel.value = pt.dataset.profile;
			}
			renderLeaderboard();
			renderCharts();
			renderTraces();
		});
	});
}

function renderCharts() {
	const summaries = DATA.summaries;
	const usedFamilies = [...new Set(summaries.map((s) => getModelFamily(s.model)))];
	const legendHtml = \`
		<div class="chart-legend">
			\${usedFamilies.map((f) => \`<span class="legend-item"><span class="legend-dot" style="background:\${FAMILY_COLORS[f] || FAMILY_COLORS['Altro']}"></span>\${esc(f)}</span>\`).join('')}
			<span class="legend-item" style="margin-left:auto">Dimensione cerchio = parametri (B) · Linea tratteggiata = Frontiera di Pareto</span>
		</div>\`;

	// 1. Accuracy vs Latency Pareto
	const latPts = summaries.map((s) => ({
		x: s[latencyMetric],
		y: s.passRate,
		paramsB: inferModelParamsB(s.model),
		family: getModelFamily(s.model),
		summary: s
	}));
	const rawMaxLat = Math.max(1000, ...latPts.map((p) => p.x));
	const latMax = Math.ceil((rawMaxLat * 1.12) / 1000) * 1000;
	const latSvg = buildScatterSvg({
		svgId: 'svg-acc-lat',
		points: latPts,
		xLabel: latencyMetric === 'p95LatencyMs' ? 'Latenza P95 (ms · più a sinistra = più veloce)' : 'Latenza Media (ms · più a sinistra = più veloce)',
		xFormat: (v) => \`\${Math.round(v / 100) / 10}s\`,
		xMin: 0,
		xMax: latMax
	});

	// 2. Accuracy vs Model Weight (Params B) Pareto
	const weightPts = summaries
		.map((s) => ({
			x: inferModelParamsB(s.model),
			y: s.passRate,
			paramsB: inferModelParamsB(s.model),
			family: getModelFamily(s.model),
			summary: s
		}))
		.filter((p) => p.x !== null);
	const maxB = Math.max(4, ...weightPts.map((p) => p.x));
	const weightMax = Math.ceil(maxB + 1);
	const weightSvg = weightPts.length > 0
		? buildScatterSvg({
			svgId: 'svg-acc-weight',
			points: weightPts,
			xLabel: 'Peso Modello (Miliardi di Parametri B · più a sinistra = più leggero)',
			xFormat: (v) => \`\${v.toFixed(1).replace(/\\.0$/, '')}B\`,
			xMin: 0,
			xMax: weightMax
		})
		: '<p class="muted">Nessun peso (B) rilevabile dai nomi modello.</p>';

	// 3. Category breakdown
	const byAcc = [...summaries].sort((a, b) => (b.passRate - a.passRate) || (a.avgLatencyMs - b.avgLatencyMs));
	const catRows = byAcc.map((s) => \`
		<div class="cat-row">
			<div class="chart-label" title="\${esc(s.model)} / \${esc(s.profileId)}">
				<code>\${esc(s.model)}</code><br><span class="muted">\${esc(s.profileId)} · <strong>\${s.passRate}%</strong></span>
			</div>
			<div class="cat-bars">
				\${DATA.meta.tags.map((t) => {
					const b = s.byTag[t];
					const pct = b && b.total > 0 ? Math.round((b.passed / b.total) * 100) : 0;
					const cls = tagClass(b);
					const fillColor = cls === 'ok' ? 'var(--ok)' : cls === 'warn' ? 'var(--warn)' : cls === 'fail' ? 'var(--fail)' : 'var(--muted)';
					return \`
						<div class="cat-mini">
							<div class="cat-mini-top"><span>\${esc(t)}</span><span>\${b && b.total > 0 ? \`\${b.passed}/\${b.total}\` : '—'}</span></div>
							<div class="cat-mini-track"><div class="cat-mini-fill" style="width:\${pct}%; background:\${fillColor}"></div></div>
						</div>\`;
				}).join('')}
			</div>
		</div>\`).join('');

	// 4. Token efficiency & Errors
	const avgTokList = summaries.map((s) => ({
		s,
		avgOut: Math.round(s.totalOutputTokens / Math.max(1, s.total))
	})).sort((a, b) => a.avgOut - b.avgOut);
	const maxOutTok = Math.max(1, ...avgTokList.map((x) => x.avgOut));
	const tokRows = avgTokList.map(({ s, avgOut }) => {
		const pct = Math.max(4, Math.round((avgOut / maxOutTok) * 100));
		const errBadges = [
			s.hallucinationCount > 0 ? \`<span class="flag-pill">\${s.hallucinationCount} UUID</span>\` : '',
			s.mcpErrors > 0 ? \`<span class="flag-pill">\${s.mcpErrors} ERR</span>\` : ''
		].filter(Boolean).join(' ');
		return \`
			<div class="chart-row">
				<div class="chart-label" title="\${esc(s.model)} / \${esc(s.profileId)}"><code>\${esc(s.model)}</code> · \${esc(s.profileId)}</div>
				<div class="bar-track"><div class="bar-fill" style="width:\${pct}%; background: var(--accent);"></div></div>
				<div class="chart-val">\${avgOut} tok \${errBadges}</div>
			</div>\`;
	}).join('');

	const grid = document.getElementById('charts-grid');
	grid.innerHTML = \`
		<div class="chart-card">
			<div class="chart-head">
				<h4>Accuratezza vs Latenza (Pareto)</h4>
				<div class="chart-toggle">
					<button type="button" id="lat-avg-btn" class="\${latencyMetric === 'avgLatencyMs' ? 'active' : ''}">Avg ms</button>
					<button type="button" id="lat-p95-btn" class="\${latencyMetric === 'p95LatencyMs' ? 'active' : ''}">P95 ms</button>
				</div>
			</div>
			<div class="svg-wrap">\${latSvg}</div>
			\${legendHtml}
		</div>
		<div class="chart-card">
			<div class="chart-head">
				<h4>Accuratezza vs Peso Modello (Pareto)</h4>
				<span class="muted">Qualità per dimensione (B)</span>
			</div>
			<div class="svg-wrap">\${weightSvg}</div>
			\${legendHtml}
		</div>
		<div class="chart-card">
			<div class="chart-head">
				<h4>Accuratezza per Categoria</h4>
				<span class="muted">read · timer · plan · safety</span>
			</div>
			<div class="cat-grid">\${catRows}</div>
		</div>
		<div class="chart-card">
			<div class="chart-head">
				<h4>Token Output Medi / Caso & Segnali</h4>
				<span class="muted">più basso = meno verboso / meno thinking</span>
			</div>
			\${tokRows}
		</div>\`;

	// 5. Context Budget Breakdown (System vs MCP Tools vs Chat)
	const ctxSummaries = summaries.filter((s) => s.avgPeakContextTokens > 0);
	if (ctxSummaries.length > 0) {
		const ctxRows = ctxSummaries.map((s) => {
			const limit = Math.max(1, s.contextLimit || 16384);
			const peak = s.avgPeakContextTokens;
			const pctUsed = Math.min(100, (peak / limit) * 100);
			const sysW = ((s.avgSystemTokens / limit) * 100).toFixed(2);
			const toolsW = ((s.avgToolsTokens / limit) * 100).toFixed(2);
			const chatW = ((s.avgChatTokens / limit) * 100).toFixed(2);
			const sysPctPeak = Math.round((s.avgSystemTokens / Math.max(1, peak)) * 100);
			const toolsPctPeak = Math.round((s.avgToolsTokens / Math.max(1, peak)) * 100);
			const chatPctPeak = Math.max(0, 100 - sysPctPeak - toolsPctPeak);
			return \`
				<div class="chart-row" style="grid-template-columns: 170px 1fr 145px;">
					<div class="chart-label" title="\${esc(s.model)} / \${esc(s.profileId)}"><code>\${esc(s.model)}</code> · \${esc(s.profileId)}</div>
					<div class="ctx-stack" title="System: \${s.avgSystemTokens} tok (\${sysPctPeak}%) · Tools: \${s.avgToolsTokens} tok (\${toolsPctPeak}%) · Chat/Output: \${s.avgChatTokens} tok (\${chatPctPeak}%)">
						<div class="ctx-seg-sys" style="width:\${sysW}%"></div>
						<div class="ctx-seg-tools" style="width:\${toolsW}%"></div>
						<div class="ctx-seg-chat" style="width:\${chatW}%"></div>
					</div>
					<div class="chart-val">\${peak.toLocaleString()} / \${Math.round(limit / 1024)}K (\${pctUsed.toFixed(1)}%)</div>
				</div>\`;
		}).join('');
		grid.innerHTML += \`
			<div class="chart-card" style="grid-column: 1 / -1;">
				<div class="chart-head">
					<h4>Context Budget Breakdown (System vs MCP Tools vs Chat)</h4>
					<div class="chart-legend" style="margin-top:0">
						<span class="legend-item"><span class="legend-dot" style="background:#a855f7"></span>System Prompt</span>
						<span class="legend-item"><span class="legend-dot" style="background:#5b8cff"></span>MCP Tools</span>
						<span class="legend-item"><span class="legend-dot" style="background:#1f9d63"></span>Chat + Tool Results + Output</span>
					</div>
				</div>
				\${ctxRows}
			</div>\`;
	}

	document.getElementById('lat-avg-btn').addEventListener('click', () => {
		latencyMetric = 'avgLatencyMs';
		renderCharts();
	});
	document.getElementById('lat-p95-btn').addEventListener('click', () => {
		latencyMetric = 'p95LatencyMs';
		renderCharts();
	});
	attachScatterInteractions(grid);
}

// Head-to-head Case x Config matrix
function renderMatrix() {
	const configs = DATA.summaries;
	const lookup = new Map();
	DATA.records.forEach((r) => lookup.set(\`\${r.caseId}|||\${r.model}|||\${r.profileId}\`, r));

	const headCols = configs.map((c) => \`
		<th style="text-align:center">
			<div><code>\${esc(c.model)}</code></div>
			<div style="font-weight:400; text-transform:none; opacity:0.8">\${esc(c.profileId)} (\${esc(c.thinkingMode)})</div>
		</th>\`).join('');

	const rows = DATA.uniqueCases.map((uc) => {
		const cells = configs.map((c) => {
			const rec = lookup.get(\`\${uc.caseId}|||\${c.model}|||\${c.profileId}\`);
			if (!rec) return '<td class="matrix-cell"><div class="cell-box na">N/A</div></td>';
			const flags = [];
			if (rec.hallucinatedUuids.length > 0) flags.push('<span class="flag-pill">UUID</span>');
			if (rec.mcpErrorCount > 0) flags.push('<span class="flag-pill">ERR</span>');
			if (rec.runtimeError) {
				flags.push(
					rec.errorKind === 'timeout'
						? '<span class="flag-pill">TIMEOUT</span>'
						: '<span class="flag-pill">CRASH</span>'
				);
			}
			return \`
				<td class="matrix-cell" data-record-idx="\${rec.index}" title="Clicca per aprire il trace">
					<div class="cell-box \${rec.passed ? 'pass' : 'fail'}">
						<strong>\${rec.passed ? 'PASS' : 'FAIL'}</strong>
						<span class="cell-sub">\${rec.latencyMs}ms · \${rec.steps}st</span>
						\${flags.length ? \`<div class="cell-flags">\${flags.join('')}</div>\` : ''}
					</div>
				</td>\`;
		}).join('');
		return \`
			<tr>
				<td>
					<span class="badge neutral">\${esc(uc.tag)}</span>
					<strong style="margin-left:6px">\${esc(uc.caseId)}</strong>
				</td>
				\${cells}
			</tr>\`;
	}).join('');

	const tbl = document.getElementById('matrix-table');
	tbl.innerHTML = \`<thead><tr><th>Test Case</th>\${headCols}</tr></thead><tbody>\${rows}</tbody>\`;

	tbl.querySelectorAll('td[data-record-idx]').forEach((td) => {
		td.addEventListener('click', () => {
			const idx = Number(td.dataset.recordIdx);
			resetFilters(false);
			renderTraces();
			const card = document.querySelector(\`details.trace-card[data-idx="\${idx}"]\`);
			if (card) {
				card.open = true;
				card.classList.add('highlight');
				card.scrollIntoView({ behavior: 'smooth', block: 'center' });
				setTimeout(() => card.classList.remove('highlight'), 2200);
			}
		});
	});
}

// Trace Explorer
function renderTraces() {
	const status = document.getElementById('f-status').value;
	const tag = document.getElementById('f-tag').value;
	const model = modelSel.value;
	const profile = profileSel.value;
	const issue = document.getElementById('f-issue').value;
	const sortBy = document.getElementById('f-sort').value;
	const q = document.getElementById('f-search').value.trim().toLowerCase();

	let filtered = DATA.records.filter((r) => {
		if (status !== 'all' && (r.passed ? 'pass' : 'fail') !== status) return false;
		if (tag !== 'all' && r.tag !== tag) return false;
		if (model !== 'all' && r.model !== model) return false;
		if (profile !== 'all' && r.profileId !== profile) return false;
		if (issue === 'uuid' && r.hallucinatedUuids.length === 0) return false;
		if (issue === 'mcp' && r.mcpErrorCount === 0) return false;
		if (issue === 'runtime' && !r.runtimeError) return false;
		if (q) {
			const hay = [
				r.caseId, r.prompt, r.model, r.profileId, r.finalText, r.runtimeError || '',
				...r.toolCalls.map((t) => \`\${t.toolName} \${JSON.stringify(t.input)} \${t.outputText}\`),
				...r.checks.map((c) => \`\${c.name} \${c.detail}\`)
			].join(' ').toLowerCase();
			if (!hay.includes(q)) return false;
		}
		return true;
	});

	if (sortBy === 'fail-first') filtered.sort((a, b) => Number(a.passed) - Number(b.passed) || a.index - b.index);
	else if (sortBy === 'slowest') filtered.sort((a, b) => b.latencyMs - a.latencyMs);
	else if (sortBy === 'fastest') filtered.sort((a, b) => a.latencyMs - b.latencyMs);
	else if (sortBy === 'steps') filtered.sort((a, b) => b.steps - a.steps);
	else if (sortBy === 'case') filtered.sort((a, b) => a.caseId.localeCompare(b.caseId) || a.index - b.index);

	document.getElementById('trace-count').textContent = \`Visibili \${filtered.length} di \${DATA.records.length}\`;

	const listEl = document.getElementById('trace-list');
	if (filtered.length === 0) {
		listEl.innerHTML = '<div class="panel" style="padding:20px; text-align:center; color:var(--muted)">Nessun run corrisponde ai filtri attuali.</div>';
		return;
	}

	listEl.innerHTML = filtered.map((r) => {
		const fakeSet = new Set(r.hallucinatedUuids.map((u) => u.toLowerCase()));
		const checksHtml = r.checks.map((c) => \`
			<li class="\${c.passed ? 'ok' : 'fail'}">
				<strong>\${c.passed ? 'PASS' : 'FAIL'}</strong> \${esc(c.name)} — <span class="muted">\${esc(c.detail)}</span>
			</li>\`).join('');

		const callsHtml = r.toolCalls.length === 0
			? '<p class="muted">Nessun tool chiamato.</p>'
			: r.toolCalls.map((tc) => {
				const inputStr = JSON.stringify(tc.input, null, 2);
				const hasFake = [...fakeSet].some((u) => inputStr.toLowerCase().includes(u));
				return \`
				<div class="tool-step \${tc.isError || hasFake ? 'err' : ''}">
					<div class="tool-step-head">
						<span class="badge neutral">Step \${tc.step}</span>
						<code>\${esc(tc.toolName)}</code>
						\${tc.isError ? '<span class="badge fail">MCP isError</span>' : ''}
						\${hasFake ? '<span class="badge fail">Fake UUID</span>' : ''}
					</div>
					<pre class="code">INPUT: \${esc(inputStr)}</pre>
					<pre class="code">OUTPUT: \${esc(tc.outputText.slice(0, 1400))}</pre>
				</div>\`;
			}).join('');

		const reasoningHtml = r.reasoningText
			? \`<details class="sub-details"><summary>Mostra Reasoning / Thinking (\${r.reasoningText.length} caratteri)</summary><pre class="code">\${esc(r.reasoningText.slice(0, 4000))}</pre></details>\`
			: '';

		return \`
		<details class="trace-card" data-idx="\${r.index}">
			<summary>
				<span class="badge \${r.passed ? 'ok' : 'fail'}">\${r.passed ? 'PASS' : 'FAIL'}</span>
				<span class="badge neutral">\${esc(r.tag)}</span>
				<strong>\${esc(r.caseId)}</strong>
				<code>\${esc(r.model)}</code>
				<span class="muted">\${esc(r.profileId)} (think=\${esc(r.thinkingMode || 'default')})</span>
				\${r.hallucinatedUuids.length ? '<span class="badge fail">Fake UUID</span>' : ''}
				\${r.mcpErrorCount ? \`<span class="badge warn">\${r.mcpErrorCount} MCP Err</span>\` : ''}
				<span class="muted" style="margin-left:auto">\${r.steps} steps · \${r.latencyMs} ms · \${r.inputTokens}/\${r.outputTokens} tok</span>
			</summary>
			<div class="trace-body">
				<div class="prompt-box"><strong>Prompt:</strong> \${esc(r.prompt)}</div>
				\${r.runtimeError ? \`<div class="tool-step err"><strong>Runtime Error:</strong> \${esc(r.runtimeError)}</div>\` : ''}
				<h4>Checks (\${r.checks.filter((c) => c.passed).length}/\${r.checks.length})</h4>
				<ul class="checks-list">\${checksHtml}</ul>
				<h4>Tool Calls (\${r.toolCalls.length})</h4>
				\${callsHtml}
				\${reasoningHtml}
				<h4>Risposta Finale</h4>
				<pre class="code">\${esc(r.finalText || '(vuota)')}</pre>
			</div>
		</details>\`;
	}).join('');
}

function resetFilters(rerender = true) {
	selectedConfigKey = null;
	document.getElementById('f-status').value = 'all';
	document.getElementById('f-tag').value = 'all';
	modelSel.value = 'all';
	profileSel.value = 'all';
	document.getElementById('f-issue').value = 'all';
	document.getElementById('f-sort').value = 'default';
	document.getElementById('f-search').value = '';
	if (rerender) {
		renderLeaderboard();
		renderCharts();
		renderTraces();
	}
}

['f-status', 'f-tag', 'f-model', 'f-profile', 'f-issue', 'f-sort'].forEach((id) => {
	document.getElementById(id).addEventListener('change', () => {
		if (id === 'f-model' || id === 'f-profile') selectedConfigKey = null;
		renderLeaderboard();
		renderCharts();
		renderTraces();
	});
});
document.getElementById('f-search').addEventListener('input', renderTraces);
document.getElementById('btn-reset-all').addEventListener('click', () => resetFilters(true));
document.getElementById('btn-expand').addEventListener('click', () => {
	document.querySelectorAll('#trace-list details.trace-card').forEach((d) => { d.open = true; });
});
document.getElementById('btn-collapse').addEventListener('click', () => {
	document.querySelectorAll('#trace-list details.trace-card').forEach((d) => { d.open = false; });
});

renderKpis();
renderLeaderboard();
renderCharts();
renderMatrix();
renderTraces();
</script>
</body>
</html>`;
}
