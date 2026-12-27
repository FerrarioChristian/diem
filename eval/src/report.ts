import { renderHtmlReport } from './ui/report-html.js';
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

export function buildHtmlReport(report: EvalSuiteReport): string {
	return renderHtmlReport(report, summarizeReport(report), ALL_TAGS);
}
