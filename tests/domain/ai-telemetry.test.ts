import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	buildAnswerTraces,
	buildOtlpTracePayload,
	createSpanId,
	createTraceId,
	encodeOtlpTracePayload,
	formatTraceForConsole,
	JsonlFileTraceSink,
	recordAiTrace,
	resolveConfiguredTraceSinks,
	type AiTraceEvent,
	type AiTraceSink
} from '#lib/server/ai/telemetry/index.js';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const ROUTER_SPAN_ID = '00f067aa0ba902b7';
const CHAT_SPAN_ID = 'b7ad6b7169203331';

describe('W3C Trace Context IDs', () => {
	test('createTraceId and createSpanId produce valid lowercase hex W3C identifiers', () => {
		const traceId = createTraceId();
		const spanId = createSpanId();
		expect(traceId).toMatch(/^[0-9a-f]{32}$/);
		expect(spanId).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe('AI telemetry formatting & label resolution', () => {
	test('buildAnswerTraces resolves entity UUIDs to labels and sorts topScores descending', () => {
		const labels = new Map([
			['activity:id-1', 'TimeTrack App'],
			['activity:id-2', 'Reading List']
		]);

		const traces = buildAnswerTraces(
			{
				target_entity: {
					id: 'target_entity',
					type: 'choice',
					selected: 'activity:id-2',
					confidence: 0.64,
					scores: {
						none: 0.12,
						'activity:id-1': 0.24,
						'activity:id-2': 0.64
					}
				},
				is_ambiguous: {
					id: 'is_ambiguous',
					type: 'noul',
					selected: 'false',
					confidence: 0.85,
					numericValue: 0.15,
					scores: { true: 0.15, false: 0.85 }
				}
			},
			labels
		);

		expect(traces.target_entity.selectedLabel).toBe('Reading List');
		expect(traces.target_entity.topScores).toEqual([
			{ key: 'activity:id-2', label: 'Reading List', probability: 0.64 },
			{ key: 'activity:id-1', label: 'TimeTrack App', probability: 0.24 },
			{ key: 'none', probability: 0.12 }
		]);
		expect(traces.is_ambiguous.numericValue).toBe(0.15);
	});

	test('formatTraceForConsole formats intent_router escalation with runner-up hint and llm.chat tool chain', () => {
		const routerEvent: AiTraceEvent = {
			kind: 'decision.intent_router',
			traceId: TRACE_ID,
			spanId: ROUTER_SPAN_ID,
			startedAtMs: 1_700_000_000_000,
			endedAtMs: 1_700_000_000_185,
			timestamp: '2026-12-19T00:00:00.000Z',
			userId: 'u-1',
			model: 'gemini-decision-2',
			latencyMs: 185,
			prompt: 'avvia lettura',
			outcome: 'escalate',
			reason: 'low_target_confidence',
			confidence: 0.64,
			policy: { minConfidence: 0.75, maxAmbiguity: 0.55 },
			answers: {
				intent: {
					id: 'intent',
					type: 'choice',
					selected: 'start_timer',
					confidence: 0.94,
					topScores: [{ key: 'start_timer', probability: 0.94 }]
				},
				target_entity: {
					id: 'target_entity',
					type: 'choice',
					selected: 'activity:id-2',
					selectedLabel: 'Reading List',
					confidence: 0.64,
					topScores: [
						{ key: 'activity:id-2', label: 'Reading List', probability: 0.64 },
						{ key: 'none', probability: 0.28 }
					]
				},
				is_ambiguous: {
					id: 'is_ambiguous',
					type: 'noul',
					selected: 'false',
					confidence: 0.85,
					numericValue: 0.15,
					topScores: []
				}
			}
		};

		const routerText = formatTraceForConsole(routerEvent);
		expect(routerText).toContain('ESCALATE (low_target_confidence)');
		expect(routerText).toContain('target_entity=Reading List(64%) [2nd: none 28%]');
		expect(routerText).toContain('is_ambiguous=15%');

		const chatEvent: AiTraceEvent = {
			kind: 'llm.chat',
			traceId: TRACE_ID,
			spanId: CHAT_SPAN_ID,
			parentSpanId: ROUTER_SPAN_ID,
			startedAtMs: 1_700_000_000_200,
			endedAtMs: 1_700_000_002_350,
			timestamp: '2026-12-19T00:01:00.000Z',
			userId: 'u-1',
			model: 'gemma-4-12b-it-Q4_K_M',
			latencyMs: 2150,
			baseUrl: 'http://192.168.0.3:8080/v1',
			enableThinking: false,
			turnCount: 1,
			lastUserPrompt: 'Pianifica domani alle 16 dentista',
			toolCalls: [
				{
					toolCallId: 'tc-1',
					toolName: 'plan_tomorrow_item',
					input: { title: 'Dentista' },
					isError: false,
					summary: 'Planned',
					startedAtMs: 1_700_000_001_000,
					endedAtMs: 1_700_000_001_022,
					durationMs: 22
				}
			],
			assistantText: 'Fatto!',
			mutated: true,
			usage: { inputTokens: 1200, outputTokens: 45 }
		};

		const chatText = formatTraceForConsole(chatEvent);
		expect(chatText).toContain('OK (mutated)');
		expect(chatText).toContain('1200in/45out tok');
		expect(chatText).toContain('plan_tomorrow_item(ok, 22ms)');
	});
});

describe('OTLP/HTTP trace payload builder', () => {
	test('links System 2 chat span to System 1 parentSpanId and nests MCP tool child spans', () => {
		const chatEvent: AiTraceEvent = {
			kind: 'llm.chat',
			traceId: TRACE_ID,
			spanId: CHAT_SPAN_ID,
			parentSpanId: ROUTER_SPAN_ID,
			startedAtMs: 1_700_000_000_200,
			endedAtMs: 1_700_000_002_350,
			timestamp: '2026-12-19T00:01:00.000Z',
			userId: 'u-1',
			model: 'gemma-4-12b-it-Q4_K_M',
			latencyMs: 2150,
			baseUrl: 'http://192.168.0.3:8080/v1',
			enableThinking: false,
			turnCount: 1,
			lastUserPrompt: 'Pianifica domani alle 16 dentista',
			toolCalls: [
				{
					toolCallId: 'tc-1',
					toolName: 'plan_tomorrow_item',
					input: { title: 'Dentista' },
					isError: false,
					summary: 'Planned',
					startedAtMs: 1_700_000_001_000,
					endedAtMs: 1_700_000_001_022,
					durationMs: 22
				}
			],
			assistantText: 'Fatto!',
			mutated: true,
			usage: { inputTokens: 1200, outputTokens: 45 }
		};

		const payload = buildOtlpTracePayload(chatEvent);
		const spans = payload.resourceSpans[0].scopeSpans[0].spans;
		expect(spans).toHaveLength(2);

		const [chatSpan, toolSpan] = spans;
		expect(chatSpan.traceId).toBe(TRACE_ID);
		expect(chatSpan.spanId).toBe(CHAT_SPAN_ID);
		expect(chatSpan.parentSpanId).toBe(ROUTER_SPAN_ID);
		expect(chatSpan.name).toBe('system2.llm_chat');

		expect(toolSpan.traceId).toBe(TRACE_ID);
		expect(toolSpan.parentSpanId).toBe(CHAT_SPAN_ID);
		expect(toolSpan.name).toBe('mcp.tool.plan_tomorrow_item');
		expect(toolSpan.spanId).toMatch(/^[0-9a-f]{16}$/);

		const protobufBytes = encodeOtlpTracePayload(payload);
		expect(protobufBytes).toBeInstanceOf(Uint8Array);
		expect(protobufBytes.byteLength).toBeGreaterThan(50);
	});
});

describe('AI telemetry sinks & dispatch', () => {
	test('resolveConfiguredTraceSinks honors env modes, auto-enables otel when endpoint is set, and defaults safely in production', () => {
		expect(resolveConfiguredTraceSinks({ NODE_ENV: 'production' })).toEqual([]);
		expect(
			resolveConfiguredTraceSinks({
				NODE_ENV: 'production',
				OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:6006/v1/traces'
			}).map((s) => s.id)
		).toEqual(['otel']);
		expect(resolveConfiguredTraceSinks({ NODE_ENV: 'development' }).map((s) => s.id)).toEqual([
			'console',
			'file'
		]);
		expect(
			resolveConfiguredTraceSinks({
				NODE_ENV: 'development',
				OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:6006/v1/traces'
			}).map((s) => s.id)
		).toEqual(['console', 'file', 'otel']);
		expect(resolveConfiguredTraceSinks({ AI_TRACE_SINKS: 'off' })).toEqual([]);
		expect(resolveConfiguredTraceSinks({ AI_TRACE_SINKS: 'file,otel' }).map((s) => s.id)).toEqual([
			'file',
			'otel'
		]);
	});

	test('JsonlFileTraceSink appends valid JSONL lines and recordAiTrace isolates failing sinks', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'timetrack-ai-trace-'));
		const filePath = join(dir, 'nested', 'traces.jsonl');

		try {
			const fileSink = new JsonlFileTraceSink(filePath);
			const failingSink: AiTraceSink = {
				id: 'broken',
				record() {
					throw new Error('sink exploded');
				}
			};

			const event: AiTraceEvent = {
				kind: 'decision.form_assist',
				traceId: TRACE_ID,
				spanId: ROUTER_SPAN_ID,
				startedAtMs: 1_700_000_000_000,
				endedAtMs: 1_700_000_000_140,
				timestamp: '2026-12-19T00:02:00.000Z',
				userId: 'u-1',
				model: 'gemini-decision-2',
				latencyMs: 140,
				target: 'activity',
				title: 'Corsa al parco',
				status: 'suggest',
				suggested: {
					categoryName: 'Health & Fitness',
					focusLevel: 'MEDIUM',
					estimatedMinutes: 45
				},
				answers: {}
			};

			recordAiTrace(event, [failingSink, fileSink]);
			await fileSink.record(event);

			const content = await readFile(filePath, 'utf8');
			const lines = content.trim().split('\n');
			expect(lines.length).toBeGreaterThanOrEqual(1);
			const parsed = JSON.parse(lines[0]) as AiTraceEvent;
			expect(parsed.kind).toBe('decision.form_assist');
			expect(parsed.traceId).toBe(TRACE_ID);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
