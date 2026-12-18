import { json } from '@sveltejs/kit';
import { stepCountIs, streamText } from 'ai';
import type { RequestHandler } from './$types';
import { AI_WRITE_TOOLS, aiChatRequestSchema, type AiStreamEvent } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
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

	let mcpClient: Awaited<ReturnType<typeof connectUserMcpClient>>;
	let tools: Awaited<ReturnType<typeof mcpClient.tools>>;
	try {
		mcpClient = await connectUserMcpClient(config.mcpUrl, config.mcpToken);
		tools = await mcpClient.tools();
	} catch (err) {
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

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const emit = (ev: AiStreamEvent) => {
				controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
			};

			let mutated = false;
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
						emit({ type: 'text-delta', text: part.text });
					} else if (part.type === 'tool-call') {
						emit({
							type: 'tool-call',
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							input:
								part.input && typeof part.input === 'object'
									? (part.input as Record<string, unknown>)
									: {}
						});
					} else if (part.type === 'tool-result') {
						const { isError, summary } = summarizeMcpToolOutput(part.output);
						if (!isError && AI_WRITE_TOOLS.has(part.toolName)) {
							mutated = true;
						}
						emit({
							type: 'tool-result',
							toolCallId: part.toolCallId,
							toolName: part.toolName,
							isError,
							summary
						});
					} else if (part.type === 'error') {
						emit({
							type: 'error',
							message: sanitizeUpstreamError(part.error, 'Stream error')
						});
					}
				}

				const usage = await result.totalUsage;
				emit({
					type: 'done',
					mutated,
					usage: {
						inputTokens: usage?.inputTokens ?? 0,
						outputTokens: usage?.outputTokens ?? 0
					}
				});
			} catch (err) {
				emit({ type: 'error', message: sanitizeUpstreamError(err, 'Stream error') });
			} finally {
				await mcpClient.close().catch(() => {});
				controller.close();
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
