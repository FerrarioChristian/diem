import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { validateAiEndpointUrl } from '#lib/domain/ai/url-guard.js';
import { shouldSendThinkingKwargs, type AiProviderConfig } from '#lib/schemas/ai.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import {
	getServerAiDefaults,
	type DecryptedUserAiSettings
} from '#lib/server/services/ai-settings.service.js';
import { addDays } from '#lib/utils/date.js';

export interface ResolvedAiConfig {
	baseUrl: string;
	model: string;
	apiKey: string;
	mcpUrl: string;
	mcpToken: string;
	enableThinking: boolean;
}

export class InvalidAiEndpointError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'InvalidAiEndpointError';
	}
}

const ASSISTANT_SYSTEM_PROMPT = `You are TimeTrack Assistant, a concise personal productivity agent.
Rules:
1. Never invent, guess, or fabricate UUIDs. Always call a read tool (search_items, get_active_timers, get_activities, get_today_agenda, get_tomorrow_plan, get_backlog) first to obtain real IDs.
2. When the user request is ambiguous or refers to an entity that does not exist in TimeTrack, ask a brief clarifying question instead of calling any write tool.
3. For dates, always use YYYY-MM-DD based on the Active Day (today) and Tomorrow provided below.
4. TimeTrack uses an overnight day-cycle: if the user asks to schedule something for "today", "now", "in X minutes", or an upcoming late-night/early-morning hour of the current waking day (e.g., at 00:30 asking for 02:00), pass date="<activeDateStr>" explicitly to plan_item (never omit date, because omitting it defaults to tomorrow).
5. Reply concisely in the same language the user used.`;

function assertSafeEndpoint(url: string, label: string): string {
	const check = validateAiEndpointUrl(url);
	if (!check.ok || !check.normalized) {
		throw new InvalidAiEndpointError(`Invalid ${label}: ${check.error ?? 'URL rejected'}`);
	}
	return check.normalized;
}

/**
 * Resolves effective System 2 (LLM + MCP) config from persisted user settings,
 * optional unsaved preview overrides (for Settings health checks), and server defaults.
 *
 * Security invariant: server-level secrets (`AI_API_KEY`, `AI_MCP_TOKEN`) and saved user
 * secrets (`saved.llmApiKey`, `saved.mcpToken`) are NEVER forwarded to a different override
 * host (prevents credential exfiltration via SSRF or preview health checks).
 */
export function resolveAiConfig(
	saved?: DecryptedUserAiSettings,
	override?: AiProviderConfig
): ResolvedAiConfig {
	const defaults = getServerAiDefaults();

	const useCustomLlm = override?.useCustom ?? saved?.llmUseCustom ?? false;
	const rawBaseUrl = useCustomLlm
		? override?.baseUrl || saved?.llmBaseUrl || defaults.llmBaseUrl
		: defaults.llmBaseUrl;
	const baseUrl = assertSafeEndpoint(rawBaseUrl, 'LLM base URL');

	const isCustomLlmHost = baseUrl !== defaults.llmBaseUrl;
	const model = useCustomLlm
		? override?.model || saved?.llmModel || defaults.llmModel
		: defaults.llmModel;
	const enableThinking = useCustomLlm
		? (override?.enableThinking ?? saved?.llmEnableThinking ?? defaults.llmEnableThinking)
		: defaults.llmEnableThinking;

	const savedLlmBaseUrl =
		saved?.llmUseCustom && saved.llmBaseUrl
			? validateAiEndpointUrl(saved.llmBaseUrl).normalized
			: defaults.llmBaseUrl;
	const allowSavedLlmKey = !override?.baseUrl || baseUrl === savedLlmBaseUrl;
	const userLlmKey = useCustomLlm
		? override?.apiKey || (allowSavedLlmKey ? saved?.llmApiKey : '') || ''
		: '';
	const apiKey =
		userLlmKey || (!isCustomLlmHost && defaults.llmApiKey ? defaults.llmApiKey : 'local-no-key');

	const useCustomMcpUrl = override?.useCustomMcpUrl ?? saved?.mcpUseCustomUrl ?? false;
	const rawMcpUrl = useCustomMcpUrl
		? override?.mcpUrl || saved?.mcpUrl || defaults.mcpUrl
		: defaults.mcpUrl;
	const mcpUrl = assertSafeEndpoint(rawMcpUrl, 'MCP URL');

	const isCustomMcpHost = mcpUrl !== defaults.mcpUrl;
	const savedMcpUrl =
		saved?.mcpUseCustomUrl && saved.mcpUrl
			? validateAiEndpointUrl(saved.mcpUrl).normalized
			: defaults.mcpUrl;
	const allowSavedMcpToken = !override?.mcpUrl || mcpUrl === savedMcpUrl;
	const userMcpToken = override?.mcpToken || (allowSavedMcpToken ? saved?.mcpToken : '') || '';
	const mcpToken = userMcpToken || (!isCustomMcpHost ? defaults.mcpToken : '');

	return {
		baseUrl,
		model,
		apiKey,
		mcpUrl,
		mcpToken,
		enableThinking
	};
}

export function buildAssistantSystemPrompt(params: {
	timezone: string;
	wakeTime?: string | null;
	bedTime?: string | null;
}): string {
	const now = new Date();
	const { activeDateStr } = resolveActiveDay(
		now,
		params.timezone,
		params.wakeTime ?? '07:00',
		params.bedTime ?? '23:00'
	);
	const tomorrowStr = addDays(activeDateStr, 1);
	const timeHm = new Intl.DateTimeFormat('en-GB', {
		timeZone: params.timezone,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(now);
	const weekday = new Intl.DateTimeFormat('en-US', {
		timeZone: params.timezone,
		weekday: 'long'
	}).format(now);
	return `${ASSISTANT_SYSTEM_PROMPT}\n\nCurrent local time: ${timeHm} (${weekday}, ${params.timezone}). Active Day (today) is ${activeDateStr}; tomorrow is ${tomorrowStr}.`;
}

export function createAiLlmProvider(
	config: ResolvedAiConfig
): ReturnType<typeof createOpenAICompatible> {
	const sendThinking = shouldSendThinkingKwargs(config.baseUrl);
	return createOpenAICompatible({
		name: 'timetrack-ai',
		baseURL: config.baseUrl,
		apiKey: config.apiKey,
		includeUsage: true,
		...(sendThinking
			? {
					transformRequestBody: (body) => ({
						...body,
						chat_template_kwargs: {
							...(typeof body.chat_template_kwargs === 'object' && body.chat_template_kwargs
								? body.chat_template_kwargs
								: {}),
							enable_thinking: config.enableThinking
						}
					})
				}
			: {})
	});
}

export async function connectUserMcpClient(mcpUrl: string, mcpToken: string): Promise<MCPClient> {
	return createMCPClient({
		transport: {
			type: 'http',
			url: mcpUrl,
			headers: {
				Authorization: `Bearer ${mcpToken}`
			}
		}
	});
}

export function summarizeMcpToolOutput(raw: unknown): { isError: boolean; summary: string } {
	if (!raw || typeof raw !== 'object') {
		return { isError: false, summary: String(raw ?? '') };
	}
	const rec = raw as Record<string, unknown>;
	const isError = Boolean(rec.isError);
	if (Array.isArray(rec.content)) {
		const texts = rec.content
			.filter(
				(item): item is { type?: string; text?: string } =>
					Boolean(item) && typeof item === 'object'
			)
			.map((item) => (typeof item.text === 'string' ? item.text : ''))
			.filter(Boolean);
		if (texts.length > 0) {
			const combined = texts.join('\n').trim();
			return {
				isError,
				summary: combined.length > 260 ? `${combined.slice(0, 260)}…` : combined
			};
		}
	}
	const fallback = JSON.stringify(raw);
	return {
		isError,
		summary: fallback.length > 260 ? `${fallback.slice(0, 260)}…` : fallback
	};
}
