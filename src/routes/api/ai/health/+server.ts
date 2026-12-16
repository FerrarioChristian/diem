import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiHealthRequestSchema } from '#lib/schemas/ai.js';
import { connectUserMcpClient, resolveAiConfig } from '#lib/server/services/ai-agent.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let rawBody: unknown = {};
	try {
		rawBody = await request.json();
	} catch {
		// Allow empty body to test server defaults
	}

	const parsed = aiHealthRequestSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid health check payload' },
			{ status: 400 }
		);
	}

	const config = resolveAiConfig(parsed.data.config);

	const checkLlm = async (): Promise<{ ok: boolean; modelsCount?: number; error?: string }> => {
		try {
			const res = await fetch(`${config.baseUrl}/models`, {
				headers:
					config.apiKey && config.apiKey !== 'local-no-key'
						? { Authorization: `Bearer ${config.apiKey}` }
						: undefined,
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
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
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
				error: err instanceof Error ? err.message : String(err)
			};
		} finally {
			await client?.close().catch(() => {});
		}
	};

	const [llm, mcp] = await Promise.all([checkLlm(), checkMcp()]);

	return json({
		resolved: {
			baseUrl: config.baseUrl,
			model: config.model,
			mcpUrl: config.mcpUrl,
			enableThinking: config.enableThinking,
			hasApiKey: Boolean(config.apiKey && config.apiKey !== 'local-no-key'),
			hasMcpToken: Boolean(config.mcpToken)
		},
		llm,
		mcp
	});
};
