import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { ConsoleTraceSink } from './console.sink.js';
import { JsonlFileTraceSink } from './jsonl.sink.js';
import { OtelTraceSink } from './otel.sink.js';
import type { AiTraceEvent, AiTraceSink } from './types.js';

export { buildAnswerTraces, formatTraceForConsole } from './format.js';
export { ConsoleTraceSink } from './console.sink.js';
export { JsonlFileTraceSink } from './jsonl.sink.js';
export { buildOtlpTracePayload, OtelTraceSink } from './otel.sink.js';
export { encodeOtlpTracePayload } from './otlp-protobuf.js';
export type * from './types.js';

const DEFAULT_TRACE_FILE = '.logs/ai-traces.jsonl';
const DEFAULT_OTLP_ENDPOINT = 'http://127.0.0.1:6006/v1/traces';

/**
 * Parses `AI_TRACE_SINKS` (`console,file,otel`, `otel`, `file`, `console`, `off`).
 * Defaults to `console,file` in development/test (automatically adding `otel` if
 * `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set) and `off` in production unless opted in.
 */
export function resolveConfiguredTraceSinks(env: NodeJS.ProcessEnv = process.env): AiTraceSink[] {
	const raw = env.AI_TRACE_SINKS?.trim().toLowerCase();
	const otlpEndpoint = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim();

	let effective = raw;
	if (!effective) {
		if (env.NODE_ENV === 'production') {
			effective = otlpEndpoint ? 'otel' : 'off';
		} else {
			effective = otlpEndpoint ? 'console,file,otel' : 'console,file';
		}
	}

	if (effective === 'off' || effective === 'none' || effective === 'false') {
		return [];
	}

	const names = new Set(
		effective
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean)
	);

	const sinks: AiTraceSink[] = [];
	if (names.has('console')) {
		sinks.push(new ConsoleTraceSink());
	}
	if (names.has('file')) {
		const traceFile = resolve(env.AI_TRACE_FILE?.trim() || DEFAULT_TRACE_FILE);
		sinks.push(new JsonlFileTraceSink(traceFile));
	}
	if (names.has('otel')) {
		sinks.push(
			new OtelTraceSink({
				endpoint: otlpEndpoint || DEFAULT_OTLP_ENDPOINT,
				serviceName: env.OTEL_SERVICE_NAME?.trim() || 'timetrack-ai'
			})
		);
	}
	return sinks;
}

let cachedSinks: AiTraceSink[] | null = null;

function getDefaultSinks(): AiTraceSink[] {
	if (!cachedSinks) {
		cachedSinks = resolveConfiguredTraceSinks();
	}
	return cachedSinks;
}

/** Generates a W3C Trace Context compliant 32-hex-char (128-bit) trace ID. */
export function createTraceId(): string {
	return randomBytes(16).toString('hex');
}

/** Generates a W3C Trace Context compliant 16-hex-char (64-bit) span ID. */
export function createSpanId(): string {
	return randomBytes(8).toString('hex');
}

/**
 * Dispatches an AI trace event to all configured sinks.
 * Strictly non-blocking and fail-safe: sink failures are swallowed so observability
 * never disrupts user requests.
 */
export function recordAiTrace(event: AiTraceEvent, sinksOverride?: AiTraceSink[]): void {
	const sinks = sinksOverride ?? getDefaultSinks();
	if (sinks.length === 0) return;

	for (const sink of sinks) {
		try {
			const maybePromise = sink.record(event);
			if (maybePromise && typeof maybePromise.catch === 'function') {
				maybePromise.catch((err) => {
					console.warn(
						`[ai-telemetry] Sink "${sink.id}" failed:`,
						err instanceof Error ? err.message : err
					);
				});
			}
		} catch (err) {
			console.warn(
				`[ai-telemetry] Sink "${sink.id}" threw:`,
				err instanceof Error ? err.message : err
			);
		}
	}
}
