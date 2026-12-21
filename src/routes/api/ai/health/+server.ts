import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiHealthRequestSchema } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import {
	InvalidAiEndpointError,
	connectUserMcpClient,
	resolveAiConfig
} from '#lib/server/services/ai-agent.service.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let rawBody: unknown = {};
	try {
		const text = await request.text();
		if (text.trim()) rawBody = JSON.parse(text);
	} catch {
		return json({ error: 'Invalid JSON request body' }, { status: 400 });
	}

	const parsed = aiHealthRequestSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid health check payload' },
			{ status: 400 }
		);
	}

	const savedSettings = await getDecryptedUserAiSettings(locals.user.id);
	let config: ReturnType<typeof resolveAiConfig>;
	try {
		config = resolveAiConfig(savedSettings, parsed.data.override);
	} catch (err) {
		if (err instanceof InvalidAiEndpointError) {
			return json({ error: err.message }, { status: 400 });
		}
		throw err;
	}

	const scope = parsed.data.scope;

	const checkLlm = async (): Promise<{ ok: boolean; modelsCount?: number; error?: string }> => {
		try {
			const res = await fetch(`${config.baseUrl}/models`, {
				headers:
					config.apiKey && config.apiKey !== 'local-no-key'
						? { Authorization: `Bearer ${config.apiKey}` }
						: undefined,
				redirect: 'error',
				signal: AbortSignal.timeout(4000)
			});
			if (!res.ok) {
				return { ok: false, error: `HTTP ${res.status}` };
			}
			const data = (await res.json().catch(() => null)) as { data?: unknown[] } | null;
			return {
				ok: true,
				modelsCount: Array.isArray(data?.data) ? data.data.length : undefined
			};
		} catch (err) {
			return { ok: false, error: sanitizeUpstreamError(err, 'LLM connection failed') };
		}
	};

	const checkMcp = async (): Promise<{ ok: boolean; toolNames: string[]; error?: string }> => {
		if (!config.mcpToken) {
			return { ok: false, toolNames: [], error: 'Missing MCP Personal Access Token' };
		}
		let client: Awaited<ReturnType<typeof connectUserMcpClient>> | undefined;
		try {
			client = await connectUserMcpClient(config.mcpUrl, config.mcpToken);
			const tools = await client.tools();
			return { ok: true, toolNames: Object.keys(tools) };
		} catch (err) {
			return {
				ok: false,
				toolNames: [],
				error: sanitizeUpstreamError(err, 'MCP connection failed')
			};
		} finally {
			await client?.close().catch(() => {});
		}
	};

	const [llm, mcp] = await Promise.all([
		scope === 'mcp' ? Promise.resolve(undefined) : checkLlm(),
		scope === 'llm' ? Promise.resolve(undefined) : checkMcp()
	]);

	return json({
		resolved: {
			baseUrl: config.baseUrl,
			model: config.model,
			mcpUrl: config.mcpUrl,
			enableThinking: config.enableThinking,
			hasApiKey: Boolean(config.apiKey && config.apiKey !== 'local-no-key'),
			hasMcpToken: Boolean(config.mcpToken)
		},
		...(llm ? { llm } : {}),
		...(mcp ? { mcp } : {})
	});
};
