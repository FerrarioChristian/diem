import { json } from '@sveltejs/kit';
import { stepCountIs, streamText } from 'ai';
import type { RequestHandler } from './$types';
import { aiChatRequestSchema, type AiStreamEvent } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import {
	createSpanId,
	createTraceId,
	recordAiTrace,
	type LlmChatToolTrace
} from '#lib/server/ai/telemetry/index.js';
import {
	InvalidAiEndpointError,
	buildAssistantSystemPrompt,
	connectUserMcpClient,
	createAiLlmProvider,
	resolveAiConfig,
	summarizeMcpToolOutput
} from '#lib/server/services/ai-agent.service.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const user = locals.user;
	if (!user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON request body' }, { status: 400 });
	}

	const parsed = aiChatRequestSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid chat payload' },
			{ status: 400 }
		);
	}

	const savedSettings = await getDecryptedUserAiSettings(user.id);
	let config: ReturnType<typeof resolveAiConfig>;
	try {
		config = resolveAiConfig(savedSettings);
	} catch (err) {
		if (err instanceof InvalidAiEndpointError) {
			return json({ error: err.message }, { status: 400 });
		}
		throw err;
	}

	if (!config.mcpToken) {
		return json(
			{
				error:
					'Missing TimeTrack MCP Personal Access Token. Create one in Settings -> AI & MCP Tokens and connect it to the assistant.'
			},
			{ status: 400 }
		);
	}

	let mcpClient: Awaited<ReturnType<typeof connectUserMcpClient>> | undefined;
	let tools: ReturnType<NonNullable<typeof mcpClient>['toolsFromDefinitions']>;
	let writeTools: Set<string>;
	try {
		mcpClient = await connectUserMcpClient(config.mcpUrl, config.mcpToken);
		const toolDefs = await mcpClient.listTools();
		tools = mcpClient.toolsFromDefinitions(toolDefs);
		writeTools = new Set(
			toolDefs.tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name)
		);
	} catch (err) {
		await mcpClient?.close().catch(() => {});
		return json(
			{
				error: `Unable to reach TimeTrack MCP server at ${config.mcpUrl}: ${sanitizeUpstreamError(err, 'Connection failed')}`
			},
			{ status: 502 }
		);
	}

	const provider = createAiLlmProvider(config);
	const system = buildAssistantSystemPrompt({
		timezone: user.timezone,
		wakeTime: user.wakeTime,
		bedTime: user.bedTime
	});
	const encoder = new TextEncoder();

	const traceId = parsed.data.traceId ?? createTraceId();
	const spanId = createSpanId();
	const parentSpanId = parsed.data.parentSpanId;
	const startedAtMs = Date.now();
	const startedAt = performance.now();
	const lastUserPrompt =
		[...parsed.data.messages].reverse().find((msg) => msg.role === 'user')?.content ?? '';

	let streamClosed = false;
	const stream = new ReadableStream<Uint8Array>({
		cancel() {
			streamClosed = true;
		},
		async start(controller) {
			const emit = (ev: AiStreamEvent) => {
				if (streamClosed) return;
				try {
					controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
				} catch {
					streamClosed = true;
				}
			};

			let mutated = false;
			let assistantText = '';
			let streamError: string | undefined;
			let finalUsage = { inputTokens: 0, outputTokens: 0 };
			const toolTraces: LlmChatToolTrace[] = [];
			const toolStartPerfById = new Map<string, number>();

			try {
				const result = streamText({
					model: provider.chatModel(config.model),
					system,
					messages: parsed.data.messages,
					tools,
					temperature: 0,
					stopWhen: stepCountIs(6),
					abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)])
				});

				for await (const part of result.fullStream) {
					if (part.type === 'text-delta') {
						assistantText += part.text;
						emit({ type: 'text-delta', text: part.text });
					} else if (part.type === 'tool-call') {
						const inputObj =
							part.input && typeof part.input === 'object'
								? (part.input as Record<string, unknown>)
								: {};
						const toolStartWallMs = Date.now();
						toolStartPerfById.set(part.toolCallId, performance.now());
						toolTraces.push({
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							input: inputObj,
							isError: false,
							summary: '',
							startedAtMs: toolStartWallMs,
							endedAtMs: toolStartWallMs,
							durationMs: 0
						});
						emit({
							type: 'tool-call',
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							input: inputObj
						});
					} else if (part.type === 'tool-result') {
						const { isError, summary } = summarizeMcpToolOutput(part.output);
						if (!isError && writeTools.has(part.toolName)) {
							mutated = true;
						}
						const startPerf = toolStartPerfById.get(part.toolCallId);
						const traceEntry = toolTraces.find((t) => t.toolCallId === part.toolCallId);
						if (traceEntry) {
							traceEntry.isError = isError;
							traceEntry.summary = summary;
							traceEntry.endedAtMs = Date.now();
							traceEntry.durationMs =
								startPerf !== undefined ? Math.round(performance.now() - startPerf) : 0;
						}
						emit({
							type: 'tool-result',
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							isError,
							summary
						});
					} else if (part.type === 'tool-error') {
						const safeMsg = sanitizeUpstreamError(part.error, 'Tool execution failed');
						const startPerf = toolStartPerfById.get(part.toolCallId);
						const traceEntry = toolTraces.find((t) => t.toolCallId === part.toolCallId);
						if (traceEntry) {
							traceEntry.isError = true;
							traceEntry.summary = safeMsg;
							traceEntry.endedAtMs = Date.now();
							traceEntry.durationMs =
								startPerf !== undefined ? Math.round(performance.now() - startPerf) : 0;
						}
						emit({
							type: 'tool-result',
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							isError: true,
							summary: safeMsg
						});
					} else if (part.type === 'error') {
						const safeMsg = sanitizeUpstreamError(part.error, 'Stream error');
						streamError = safeMsg;
						emit({
							type: 'error',
							message: safeMsg
						});
					}
				}

				const usage = await result.totalUsage;
				finalUsage = {
					inputTokens: usage?.inputTokens ?? 0,
					outputTokens: usage?.outputTokens ?? 0
				};
				emit({
					type: 'done',
					mutated,
					usage: finalUsage
				});
			} catch (err) {
				streamError = sanitizeUpstreamError(err, 'Stream error');
				emit({ type: 'error', message: streamError });
			} finally {
				const endedAtMs = Date.now();
				recordAiTrace({
					kind: 'llm.chat',
					traceId,
					spanId,
					...(parentSpanId ? { parentSpanId } : {}),
					startedAtMs,
					endedAtMs,
					timestamp: new Date(endedAtMs).toISOString(),
					userId: user.id,
					model: config.model,
					latencyMs: Math.round(performance.now() - startedAt),
					baseUrl: config.baseUrl,
					enableThinking: config.enableThinking,
					turnCount: parsed.data.messages.length,
					lastUserPrompt,
					toolCalls: toolTraces,
					assistantText:
						assistantText.length > 2_000 ? `${assistantText.slice(0, 2_000)}…` : assistantText,
					mutated,
					usage: finalUsage,
					...(streamError ? { error: streamError } : {})
				});
				await mcpClient.close().catch(() => {});
				if (!streamClosed) {
					streamClosed = true;
					try {
						controller.close();
					} catch {
						// Stream already cancelled by client
					}
				}
			}
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'application/x-ndjson; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform'
		}
	});
};
