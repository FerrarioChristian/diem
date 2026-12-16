import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { shouldSendThinkingKwargs, type AiProviderConfig } from '#lib/schemas/ai.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { addDays } from '#lib/utils/date.js';

export interface ResolvedAiConfig {
	baseUrl: string;
	model: string;
	apiKey: string;
	mcpUrl: string;
	mcpToken: string;
	enableThinking: boolean;
}

const DEFAULT_LLM_BASE_URL = 'http://192.168.0.3:8080/v1';
const DEFAULT_LLM_MODEL = 'gemma-4-12b-it-Q4_K_M';
const DEFAULT_MCP_URL = 'http://127.0.0.1:3001/mcp';

const ASSISTANT_SYSTEM_PROMPT = `You are TimeTrack Assistant, a concise personal productivity agent.
Rules:
1. Never invent, guess, or fabricate UUIDs. Always call a read tool (get_activities, get_today_agenda, get_tomorrow_plan, get_backlog) first to obtain real IDs.
2. When the user request is ambiguous or refers to an entity that does not exist in TimeTrack, ask a brief clarifying question instead of calling any write tool.
3. For dates, always use YYYY-MM-DD based on the Active Day (today) and Tomorrow provided below.
4. TimeTrack uses an overnight day-cycle: if the user asks to schedule something for "today", "now", "in X minutes", or an upcoming late-night/early-morning hour of the current waking day (e.g., at 00:30 asking for 02:00), pass date="<activeDateStr>" explicitly to plan_tomorrow_item (never omit date, because omitting it defaults to tomorrow).
5. Reply concisely in the same language the user used.`;

export function resolveAiConfig(override?: AiProviderConfig): ResolvedAiConfig {
	const envThinking = process.env.AI_ENABLE_THINKING;
	const defaultThinking = envThinking === 'true' || envThinking === '1';

	return {
		baseUrl: (override?.baseUrl || process.env.AI_BASE_URL || DEFAULT_LLM_BASE_URL).replace(
			/\/+$/,
			''
		),
		model: override?.model || process.env.AI_MODEL || DEFAULT_LLM_MODEL,
		apiKey: override?.apiKey || process.env.AI_API_KEY || 'local-no-key',
		mcpUrl: (override?.mcpUrl || process.env.AI_MCP_URL || DEFAULT_MCP_URL).replace(/\/+$/, ''),
		mcpToken: override?.mcpToken || process.env.AI_MCP_TOKEN || '',
		enableThinking: override?.enableThinking ?? defaultThinking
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
