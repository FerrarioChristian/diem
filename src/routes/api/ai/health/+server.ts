import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiHealthRequestSchema } from '#lib/schemas/ai.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import { parseOptionalJsonBody, requireApiUser } from '#lib/server/http/api.js';
import {
	InvalidAiEndpointError,
	connectUserMcpClient,
	resolveAiConfig
} from '#lib/server/services/ai-agent.service.js';
import { getDecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseOptionalJsonBody(request, aiHealthRequestSchema, { scope: 'all' });
	if (!body.ok) return body.response;

	const savedSettings = await getDecryptedUserAiSettings(auth.data.id);
	let config: ReturnType<typeof resolveAiConfig>;
	try {
		config = resolveAiConfig(savedSettings, body.data.override);
	} catch (err) {
		if (err instanceof InvalidAiEndpointError) {
			return json({ error: err.message }, { status: 400 });
		}
		throw err;
	}

	const scope = body.data.scope;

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
