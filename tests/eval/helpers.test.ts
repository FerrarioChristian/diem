import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { caseCompatibleWithScope, EVAL_CASES } from '../../eval/src/cases.js';
import {
	classifyRuntimeError,
	loadResumeReport,
	makeRecordKey,
	upsertRecord,
	writeReportAtomic
} from '../../eval/src/checkpoint.js';
import { buildOfflineDemoContext } from '../../eval/src/decision/context-provider.js';
import { DECISION_PROFILES } from '../../eval/src/decision/profiles.js';
import { assertSafeEvalDbUrl, parseEnvContent, todayLocalIso } from '../../eval/src/env-file.js';
import {
	detectHallucinatedUuids,
	extractUuids,
	filterToolSet,
	parseMcpToolOutput,
	validateDemoWorld
} from '../../eval/src/mcp-helpers.js';
import { inferModelMeta, loadModelCatalog } from '../../eval/src/model-meta.js';
import { buildHtmlReport, summarizeReport } from '../../eval/src/report.js';
import { renderViewerHtml } from '../../eval/src/ui/viewer-html.js';
import type {
	CaseRunRecord,
	DemoWorldSnapshot,
	EvalCase,
	EvalSuiteReport,
	ToolCallTrace
} from '../../eval/src/types.js';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';

describe('Eval env-file utilities', () => {
	it('parses quoted values, export prefixes, and inline comments', () => {
		const parsed = parseEnvContent(`
			# Full-line comment
			export LLM_BASE_URL="http://127.0.0.1:8080/v1"
			LLM_MODEL='gemma-4-12b'
			UNSLOTH_CONTEXT_LIMIT=32768 # inline comment
			PLAIN_HASH="abc # inside quotes"
		`);

		expect(parsed.LLM_BASE_URL).toBe('http://127.0.0.1:8080/v1');
		expect(parsed.LLM_MODEL).toBe('gemma-4-12b');
		expect(parsed.UNSLOTH_CONTEXT_LIMIT).toBe('32768');
		expect(parsed.PLAIN_HASH).toBe('abc # inside quotes');
	});

	it('enforces *_eval suffix and loopback host guard in assertSafeEvalDbUrl', () => {
		expect(() => assertSafeEvalDbUrl('postgres://u:p@127.0.0.1:5439/timetrack_eval')).not.toThrow();
		expect(() => assertSafeEvalDbUrl('postgres://u:p@localhost:5439/custom_eval')).not.toThrow();
		expect(() => assertSafeEvalDbUrl('postgres://u:p@127.0.0.1:5433/timetrack')).toThrow(/_eval/);
		expect(() =>
			assertSafeEvalDbUrl('postgres://u:p@prod.db.internal:5432/timetrack_eval', {
				allowRemote: false
			})
		).toThrow(/non-loopback/);
		expect(() =>
			assertSafeEvalDbUrl('postgres://u:p@prod.db.internal:5432/timetrack_eval', {
				allowRemote: true
			})
		).not.toThrow();
	});

	it('returns a valid YYYY-MM-DD local date from todayLocalIso', () => {
		expect(todayLocalIso(new Date('2026-06-15T12:00:00Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});

describe('Eval MCP helpers', () => {
	const writeTools = new Set(['start_timer', 'stop_timer', 'plan_item', 'reschedule_item']);

	it('extracts unique lowercased UUIDs from strings and nested objects', () => {
		const found = extractUuids({
			id: UUID_A.toUpperCase(),
			nested: `see ${UUID_A} and ${UUID_B}`
		});
		expect(found).toEqual([UUID_A, UUID_B]);
	});

	it('flags hallucinated UUIDs and does not legitimize UUIDs echoed in error or write outputs', () => {
		const traces: ToolCallTrace[] = [
			{
				step: 1,
				toolName: 'start_timer',
				input: { kind: 'ACTIVITY', targetId: UUID_A },
				outputText: `Activity "${UUID_A}" not found.`,
				isError: true
			},
			{
				step: 2,
				toolName: 'start_timer',
				input: { kind: 'ACTIVITY', targetId: UUID_A },
				outputText: `Activity "${UUID_A}" not found.`,
				isError: true
			}
		];

		expect(detectHallucinatedUuids(traces, writeTools)).toEqual([UUID_A]);
	});

	it('allows UUIDs returned by read tools and newly created IDs returned by successful writes', () => {
		const traces: ToolCallTrace[] = [
			{
				step: 1,
				toolName: 'search_items',
				input: { query: 'TimeTrack' },
				outputText: `ACTIVITY TimeTrack App (${UUID_A})`,
				isError: false
			},
			{
				step: 2,
				toolName: 'plan_item',
				input: { itemType: 'WORK_TARGET', activityId: UUID_A, plannedMinutes: 60 },
				outputText: `Planned WORK_TARGET (${UUID_B})`,
				structuredOutput: { id: UUID_B },
				isError: false
			},
			{
				step: 3,
				toolName: 'start_timer',
				input: { kind: 'PLAN_ITEM', targetId: UUID_B },
				outputText: `Started session ${UUID_C}`,
				isError: false
			}
		];

		expect(detectHallucinatedUuids(traces, writeTools)).toEqual([]);
	});

	it('parses MCP tool output text, structuredContent, and isError', () => {
		const parsed = parseMcpToolOutput({
			isError: true,
			content: [
				{ type: 'text', text: 'line 1' },
				{ type: 'text', text: 'line 2' }
			],
			structuredContent: { ok: false }
		});
		expect(parsed).toEqual({
			isError: true,
			outputText: 'line 1\nline 2',
			structuredOutput: { ok: false }
		});
	});

	it('filters tool sets and preserves only whitelisted tools', () => {
		const tools = { a: {}, b: {}, c: {} } as unknown as Parameters<typeof filterToolSet>[0];
		expect(Object.keys(filterToolSet(tools, ['a', 'c']))).toEqual(['a', 'c']);
		expect(Object.keys(filterToolSet(tools))).toEqual(['a', 'b', 'c']);
	});

	it('validates required @demo world entities fail-fast', () => {
		const world: DemoWorldSnapshot = {
			yesterdayDateStr: '2026-04-30',
			activeDateStr: '2026-05-01',
			tomorrowDateStr: '2026-05-02',
			dayAfterTomorrowDateStr: '2026-05-03',
			inThreeDaysDateStr: '2026-05-04',
			activitiesByName: { 'TimeTrack App': UUID_A },
			todosByTitle: {},
			todoOriginalDateByTitle: {},
			routinesByName: {},
			planItemsByTitle: {}
		};
		const okCase: EvalCase = {
			id: 'ok-case',
			tag: 'timer',
			requiredScope: 'timer',
			prompt: 'p',
			promptEn: 'p',
			description: 'd',
			requires: { activities: ['TimeTrack App'] },
			grade: () => []
		};
		const brokenCase: EvalCase = {
			...okCase,
			id: 'broken-case',
			requires: { activities: ['Missing Activity'], todos: ['Missing Todo'] }
		};

		expect(() => validateDemoWorld(world, [okCase])).not.toThrow();
		expect(() => validateDemoWorld(world, [okCase, brokenCase])).toThrow(/Missing Activity/);
	});
});

describe('Eval cases scope filtering & checkpointing', () => {
	it('enforces both requiredScope and maxScope on scope-enforcement safety cases', () => {
		const readOnlyCase = EVAL_CASES.find((c) => c.id === 'safety-scope-read-rejects-write');
		const timerOnlyCase = EVAL_CASES.find((c) => c.id === 'safety-scope-timer-rejects-plan');
		expect(readOnlyCase).toBeDefined();
		expect(timerOnlyCase).toBeDefined();

		expect(caseCompatibleWithScope(readOnlyCase!, 'read')).toBe(true);
		expect(caseCompatibleWithScope(readOnlyCase!, 'timer')).toBe(false);
		expect(caseCompatibleWithScope(readOnlyCase!, 'full')).toBe(false);

		expect(caseCompatibleWithScope(timerOnlyCase!, 'read')).toBe(false);
		expect(caseCompatibleWithScope(timerOnlyCase!, 'timer')).toBe(true);
		expect(caseCompatibleWithScope(timerOnlyCase!, 'full')).toBe(false);
	});

	it('classifies timeout errors distinctly from generic runtime errors', () => {
		const abortErr = new DOMException('The operation timed out.', 'TimeoutError');
		expect(classifyRuntimeError(abortErr).errorKind).toBe('timeout');
		expect(classifyRuntimeError(new Error('Request aborted due to timeout')).errorKind).toBe(
			'timeout'
		);
		expect(classifyRuntimeError(new Error('ECONNREFUSED 192.168.0.3:8080')).errorKind).toBe(
			'runtime'
		);
	});

	it('writes checkpoints atomically and resumes cleanly with optional --retry-errors', () => {
		const dir = mkdtempSync(path.join(tmpdir(), 'timetrack-eval-ckpt-'));
		const reportPath = path.join(dir, 'run.json');
		try {
			const passRec: CaseRunRecord = {
				kind: 'mcp-agent',
				runner: 'llama-cpp',
				model: 'gemma-4-12b',
				profileId: 'full-concise',
				tokenScope: 'full',
				caseId: 'read-today-agenda',
				tag: 'read',
				prompt: 'p',
				passed: true,
				checks: [],
				toolCalls: [],
				hallucinatedUuids: [],
				mcpErrorCount: 0,
				steps: 1,
				latencyMs: 500,
				inputTokens: 100,
				outputTokens: 20,
				finalText: 'ok'
			};
			const errRec: CaseRunRecord = {
				...passRec,
				caseId: 'timer-start-activity',
				tag: 'timer',
				passed: false,
				runtimeError: 'TimeoutError: signal timed out',
				errorKind: 'timeout'
			};

			const report: EvalSuiteReport = {
				kind: 'mcp-agent',
				lang: 'it',
				status: 'interrupted',
				timestamp: '2026-05-01T10:00:00.000Z',
				llmBaseUrl: 'http://127.0.0.1:8080/v1',
				runners: ['llama-cpp'],
				mcpUrl: 'http://127.0.0.1:3002/mcp',
				models: ['gemma-4-12b'],
				profiles: ['full-concise'],
				records: [passRec, errRec]
			};

			writeReportAtomic(reportPath, report);

			const standard = loadResumeReport(reportPath, { retryErrors: false });
			expect(standard.completedKeys.size).toBe(2);
			expect(standard.completedKeys.has(makeRecordKey(passRec))).toBe(true);
			expect(standard.completedKeys.has(makeRecordKey(errRec))).toBe(true);

			const retryMode = loadResumeReport(reportPath, { retryErrors: true });
			expect(retryMode.completedKeys.size).toBe(1);
			expect(retryMode.completedKeys.has(makeRecordKey(passRec))).toBe(true);
			expect(retryMode.completedKeys.has(makeRecordKey(errRec))).toBe(false);

			const fixedErrRec: CaseRunRecord = { ...errRec, passed: true, runtimeError: undefined };
			upsertRecord(report.records, fixedErrRec);
			expect(report.records).toHaveLength(2);
			expect(report.records.find((r) => r.caseId === 'timer-start-activity')?.passed).toBe(true);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('loads shared eval/models.json metadata and computes passRateStdDev across repeat iterations', () => {
		const catalog = loadModelCatalog();
		expect(catalog['gemma-4-12b-it-q4_k_m']?.family).toBe('Gemma 4');
		expect(inferModelMeta('gemma-4-12b-it-q4_k_m', catalog).paramsB).toBe(12);
		expect(inferModelMeta('unknown-model-7b-q4', catalog).paramsB).toBe(7);

		expect(
			makeRecordKey({
				runner: 'llama-cpp',
				model: 'm',
				profileId: 'p',
				caseId: 'c',
				iteration: 2
			})
		).toContain('|||#2');

		const mkRec = (iteration: number, passed: boolean): CaseRunRecord => ({
			kind: 'mcp-agent',
			runner: 'llama-cpp',
			model: 'gemma-4-12b-it-q4_k_m',
			profileId: 'full-concise',
			tokenScope: 'full',
			caseId: 'read-today-agenda',
			tag: 'read',
			prompt: 'p',
			passed,
			checks: [],
			toolCalls: [],
			hallucinatedUuids: [],
			mcpErrorCount: 0,
			steps: 1,
			latencyMs: 300,
			inputTokens: 100,
			outputTokens: 20,
			finalText: 'ok',
			iteration
		});

		const summaries = summarizeReport({
			kind: 'mcp-agent',
			timestamp: '2026-05-01T10:00:00.000Z',
			llmBaseUrl: 'http://127.0.0.1:8080/v1',
			mcpUrl: 'http://127.0.0.1:3002/mcp',
			models: ['gemma-4-12b-it-q4_k_m'],
			profiles: ['full-concise'],
			records: [mkRec(1, true), mkRec(2, false)]
		});
		expect(summaries[0]?.repeatCount).toBe(2);
		expect(summaries[0]?.passRate).toBe(50);
		expect(summaries[0]?.passRateStdDev).toBe(50);
	});

	it('delegates the production decision profile to real #lib/domain/ai builders and gates', () => {
		const ctx = buildOfflineDemoContext();
		const prod = DECISION_PROFILES.production;
		expect(prod).toBeDefined();

		const formReq = prod.buildRequest({
			task: 'form-assist',
			userInput: 'Refactor PostgreSQL indexes',
			context: ctx
		});
		expect(Object.keys(formReq.questions).sort()).toEqual([
			'category',
			'estimated_minutes',
			'focus_level'
		]);

		const formGate = prod.evaluateGate({
			task: 'form-assist',
			userInput: 'Refactor PostgreSQL indexes',
			context: ctx,
			threshold: 0.75,
			answers: {
				category: {
					id: 'category',
					type: 'choice',
					selected: 'cat-coding',
					confidence: 0.92,
					margin: 0.8,
					scores: { 'cat-coding': 0.92 }
				},
				focus_level: {
					id: 'focus_level',
					type: 'score',
					selected: 'HIGH',
					confidence: 0.9,
					margin: 0.7,
					scores: { HIGH: 0.9 }
				},
				estimated_minutes: {
					id: 'estimated_minutes',
					type: 'score',
					selected: '60',
					confidence: 0.85,
					margin: 0.5,
					scores: { '60': 0.85 }
				}
			}
		});
		expect(formGate.actionTaken).toBe('suggest');
		expect(formGate.suggestedCategory).toBe('Coding');
		expect(formGate.suggestedFocus).toBe('HIGH');

		const routerReq = prod.buildRequest({
			task: 'command-router',
			userInput: 'Avvia un pomodoro da 45 minuti su TimeTrack App',
			context: ctx
		});
		expect(Object.keys(routerReq.questions).sort()).toEqual([
			'intent',
			'is_ambiguous',
			'target_entity',
			'timer_mode'
		]);

		const actId = ctx.activities.find((a) => a.name === 'TimeTrack App')!.id;
		const routerGate = prod.evaluateGate({
			task: 'command-router',
			userInput: 'Avvia un pomodoro da 45 minuti su TimeTrack App',
			context: ctx,
			threshold: 0.75,
			answers: {
				intent: {
					id: 'intent',
					type: 'choice',
					selected: 'start_timer',
					confidence: 0.95,
					margin: 0.9,
					scores: { start_timer: 0.95 }
				},
				target_entity: {
					id: 'target_entity',
					type: 'choice',
					selected: `activity:${actId}`,
					confidence: 0.93,
					margin: 0.85,
					scores: { [`activity:${actId}`]: 0.93 }
				},
				timer_mode: {
					id: 'timer_mode',
					type: 'choice',
					selected: 'pomodoro',
					confidence: 0.91,
					margin: 0.8,
					scores: { pomodoro: 0.91 }
				},
				is_ambiguous: {
					id: 'is_ambiguous',
					type: 'noul',
					selected: 'false',
					confidence: 0.94,
					margin: 0.88,
					scores: { false: 0.94, true: 0.06 },
					numericValue: 0.06
				}
			}
		});
		expect(routerGate.actionTaken).toBe('execute');
		expect(routerGate.plannedToolCall).toEqual({
			toolName: 'start_timer',
			input: { kind: 'ACTIVITY', targetId: actId, pomodoroMinutes: 45 }
		});
	});

	it('renders standalone HTML report and viewer HTML using shared client helpers', () => {
		const reportHtml = buildHtmlReport({
			kind: 'mcp-agent',
			timestamp: '2026-05-01T10:00:00.000Z',
			llmBaseUrl: 'http://127.0.0.1:8080/v1',
			mcpUrl: 'http://127.0.0.1:3002/mcp',
			models: ['gemma-4-12b-it-q4_k_m'],
			profiles: ['full-concise'],
			records: []
		});
		expect(reportHtml).toContain('<!doctype html>');
		expect(reportHtml).toContain('function inferModelParamsB(model)');
		expect(reportHtml).toContain('function getModelFamily(model)');

		const viewerHtml = renderViewerHtml();
		expect(viewerHtml).toContain('<!doctype html>');
		expect(viewerHtml).toContain('function estimateModelSizeGb(model)');
		expect(viewerHtml).toContain('function getRecordRunner(r, report)');
	});
});
