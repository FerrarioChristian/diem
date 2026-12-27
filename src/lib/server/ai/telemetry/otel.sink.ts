import { randomBytes } from 'node:crypto';
import { encodeOtlpTracePayload } from './otlp-protobuf.js';
import type { AiTraceEvent, AiTraceSink, DecisionAnswerTrace } from './types.js';

export interface OtlpKeyValue {
	key: string;
	value:
		| { stringValue: string }
		| { intValue: string }
		| { doubleValue: number }
		| { boolValue: boolean };
}

export interface OtlpSpan {
	traceId: string;
	spanId: string;
	parentSpanId?: string;
	name: string;
	kind: number;
	startTimeUnixNano: string;
	endTimeUnixNano: string;
	attributes: OtlpKeyValue[];
	status: {
		code: 1 | 2;
		message?: string;
	};
}

export interface OtlpTracePayload {
	resourceSpans: Array<{
		resource: { attributes: OtlpKeyValue[] };
		scopeSpans: Array<{
			scope: { name: string; version: string };
			spans: OtlpSpan[];
		}>;
	}>;
}

const SPAN_KIND_INTERNAL = 1;
const STATUS_CODE_OK = 1;
const STATUS_CODE_ERROR = 2;

function msToUnixNano(ms: number): string {
	return `${Math.max(0, Math.round(ms))}000000`;
}

function strAttr(key: string, val: string): OtlpKeyValue {
	return { key, value: { stringValue: val } };
}

function intAttr(key: string, val: number): OtlpKeyValue {
	return { key, value: { intValue: String(Math.round(val)) } };
}

function doubleAttr(key: string, val: number): OtlpKeyValue {
	return { key, value: { doubleValue: val } };
}

function boolAttr(key: string, val: boolean): OtlpKeyValue {
	return { key, value: { boolValue: val } };
}

function buildDecisionAnswerAttributes(
	answers: Record<string, DecisionAnswerTrace>
): OtlpKeyValue[] {
	const attrs: OtlpKeyValue[] = [];
	for (const ans of Object.values(answers)) {
		const prefix = `timetrack.decision.${ans.id}`;
		attrs.push(strAttr(`${prefix}.selected`, ans.selectedLabel ?? ans.selected));
		attrs.push(doubleAttr(`${prefix}.confidence`, ans.confidence));
		if (ans.numericValue !== undefined) {
			attrs.push(doubleAttr(`${prefix}.numeric_value`, ans.numericValue));
		}
		if (ans.topScores.length > 0) {
			attrs.push(
				strAttr(
					`${prefix}.top_scores`,
					JSON.stringify(
						ans.topScores.map((s) => ({
							option: s.label ?? s.key,
							probability: s.probability
						}))
					)
				)
			);
		}
	}
	return attrs;
}

function buildSpansForEvent(event: AiTraceEvent): OtlpSpan[] {
	const startNano = msToUnixNano(event.startedAtMs);
	const endNano = msToUnixNano(Math.max(event.endedAtMs, event.startedAtMs + 1));

	if (event.kind === 'decision.intent_router') {
		const attrs: OtlpKeyValue[] = [
			strAttr('openinference.span.kind', 'GUARDRAIL'),
			strAttr('llm.model_name', event.model),
			strAttr('gen_ai.request.model', event.model),
			strAttr('input.value', event.prompt),
			strAttr(
				'output.value',
				JSON.stringify({
					outcome: event.outcome,
					reason: event.reason,
					action: event.action,
					answers: event.answers
				})
			),
			strAttr('timetrack.router.outcome', event.outcome),
			doubleAttr('timetrack.router.policy.min_confidence', event.policy.minConfidence),
			doubleAttr('timetrack.router.policy.max_ambiguity', event.policy.maxAmbiguity),
			intAttr('timetrack.latency_ms', event.latencyMs),
			...buildDecisionAnswerAttributes(event.answers)
		];
		if (event.reason) attrs.push(strAttr('timetrack.router.reason', event.reason));
		if (event.confidence !== undefined) {
			attrs.push(doubleAttr('timetrack.router.confidence', event.confidence));
		}
		if (event.inputContext) {
			attrs.push(strAttr('timetrack.router.input_context', event.inputContext));
		}

		return [
			{
				traceId: event.traceId,
				spanId: event.spanId,
				...(event.parentSpanId ? { parentSpanId: event.parentSpanId } : {}),
				name: 'system1.intent_router',
				kind: SPAN_KIND_INTERNAL,
				startTimeUnixNano: startNano,
				endTimeUnixNano: endNano,
				attributes: attrs,
				status: event.error
					? { code: STATUS_CODE_ERROR, message: event.error }
					: { code: STATUS_CODE_OK }
			}
		];
	}

	if (event.kind === 'decision.form_assist') {
		const attrs: OtlpKeyValue[] = [
			strAttr('openinference.span.kind', 'CHAIN'),
			strAttr('llm.model_name', event.model),
			strAttr('gen_ai.request.model', event.model),
			strAttr('input.value', `[${event.target}] ${event.title}`),
			strAttr(
				'output.value',
				JSON.stringify({
					status: event.status,
					suggested: event.suggested,
					answers: event.answers
				})
			),
			strAttr('timetrack.form_assist.target', event.target),
			strAttr('timetrack.form_assist.status', event.status),
			intAttr('timetrack.latency_ms', event.latencyMs),
			...buildDecisionAnswerAttributes(event.answers)
		];

		return [
			{
				traceId: event.traceId,
				spanId: event.spanId,
				...(event.parentSpanId ? { parentSpanId: event.parentSpanId } : {}),
				name: 'system1.form_assist',
				kind: SPAN_KIND_INTERNAL,
				startTimeUnixNano: startNano,
				endTimeUnixNano: endNano,
				attributes: attrs,
				status: event.error
					? { code: STATUS_CODE_ERROR, message: event.error }
					: { code: STATUS_CODE_OK }
			}
		];
	}

	// System 2: llm.chat + nested child spans for every MCP tool call
	const chatAttrs: OtlpKeyValue[] = [
		strAttr('openinference.span.kind', 'LLM'),
		strAttr('llm.model_name', event.model),
		strAttr('gen_ai.request.model', event.model),
		strAttr('input.value', event.lastUserPrompt),
		strAttr('output.value', event.assistantText),
		intAttr('llm.token_count.prompt', event.usage.inputTokens),
		intAttr('llm.token_count.completion', event.usage.outputTokens),
		intAttr('llm.token_count.total', event.usage.inputTokens + event.usage.outputTokens),
		intAttr('gen_ai.usage.input_tokens', event.usage.inputTokens),
		intAttr('gen_ai.usage.output_tokens', event.usage.outputTokens),
		strAttr('timetrack.llm.base_url', event.baseUrl),
		boolAttr('timetrack.llm.enable_thinking', event.enableThinking),
		boolAttr('timetrack.llm.mutated', event.mutated),
		intAttr('timetrack.llm.turn_count', event.turnCount),
		intAttr('timetrack.latency_ms', event.latencyMs)
	];

	const chatSpan: OtlpSpan = {
		traceId: event.traceId,
		spanId: event.spanId,
		...(event.parentSpanId ? { parentSpanId: event.parentSpanId } : {}),
		name: 'system2.llm_chat',
		kind: SPAN_KIND_INTERNAL,
		startTimeUnixNano: startNano,
		endTimeUnixNano: endNano,
		attributes: chatAttrs,
		status: event.error
			? { code: STATUS_CODE_ERROR, message: event.error }
			: { code: STATUS_CODE_OK }
	};

	const toolSpans: OtlpSpan[] = event.toolCalls.map((tc) => ({
		traceId: event.traceId,
		spanId: randomBytes(8).toString('hex'),
		parentSpanId: event.spanId,
		name: `mcp.tool.${tc.toolName}`,
		kind: SPAN_KIND_INTERNAL,
		startTimeUnixNano: msToUnixNano(tc.startedAtMs),
		endTimeUnixNano: msToUnixNano(Math.max(tc.endedAtMs, tc.startedAtMs + 1)),
		attributes: [
			strAttr('openinference.span.kind', 'TOOL'),
			strAttr('tool.name', tc.toolName),
			strAttr('tool.parameters', JSON.stringify(tc.input)),
			strAttr('input.value', JSON.stringify(tc.input)),
			strAttr('output.value', tc.summary),
			intAttr('timetrack.tool.duration_ms', tc.durationMs)
		],
		status: tc.isError
			? { code: STATUS_CODE_ERROR, message: tc.summary || 'MCP tool error' }
			: { code: STATUS_CODE_OK }
	}));

	return [chatSpan, ...toolSpans];
}

/**
 * Pure serializer from TimeTrack's internal `AiTraceEvent` into a standard
 * OTLP/HTTP JSON (`ExportTraceServiceRequest`) payload compatible with
 * Arize Phoenix, Jaeger, Grafana Tempo, and Datadog.
 */
export function buildOtlpTracePayload(
	event: AiTraceEvent,
	serviceName = 'timetrack-ai',
	projectName = 'timetrack'
): OtlpTracePayload {
	return {
		resourceSpans: [
			{
				resource: {
					attributes: [
						strAttr('service.name', serviceName),
						strAttr('openinference.project.name', projectName)
					]
				},
				scopeSpans: [
					{
						scope: {
							name: 'timetrack.ai.telemetry',
							version: '1.0.0'
						},
						spans: buildSpansForEvent(event)
					}
				]
			}
		]
	};
}

/**
 * OpenTelemetry OTLP/HTTP JSON Trace Sink.
 * Works out of the box with Arize Phoenix (`http://localhost:6006/v1/traces`)
 * or any OTLP-compatible collector (`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`).
 */
export class OtelTraceSink implements AiTraceSink {
	readonly id = 'otel';
	private readonly endpoint: string;
	private readonly serviceName: string;
	private readonly projectName: string;
	private warnedOnce = false;

	constructor(options: { endpoint: string; serviceName?: string; projectName?: string }) {
		this.endpoint = options.endpoint;
		this.serviceName = options.serviceName ?? 'timetrack-ai';
		this.projectName = options.projectName ?? 'timetrack';
	}

	async record(event: AiTraceEvent): Promise<void> {
		try {
			const payload = buildOtlpTracePayload(event, this.serviceName, this.projectName);
			const body = encodeOtlpTracePayload(payload);
			const res = await fetch(this.endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-protobuf' },
				body: new Blob([body.slice()], { type: 'application/x-protobuf' }),
				signal: AbortSignal.timeout(2_500)
			});
			if (!res.ok && !this.warnedOnce) {
				this.warnedOnce = true;
				console.warn(`[ai-telemetry] OTLP endpoint ${this.endpoint} returned HTTP ${res.status}`);
			}
			await res.body?.cancel();
		} catch (err) {
			if (!this.warnedOnce) {
				this.warnedOnce = true;
				console.warn(
					`[ai-telemetry] OTLP collector unreachable at ${this.endpoint} (start with "bun run telemetry:start"):`,
					err instanceof Error ? err.message : err
				);
			}
		}
	}
}
