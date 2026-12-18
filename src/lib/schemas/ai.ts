import { z } from 'zod';

const optionalHttpUrlSchema = z
	.string()
	.trim()
	.refine(
		(val) => {
			if (!val) return true;
			try {
				const parsed = new URL(val);
				return parsed.protocol === 'http:' || parsed.protocol === 'https:';
			} catch {
				return false;
			}
		},
		{ message: 'Must be a valid http:// or https:// URL' }
	)
	.optional()
	.transform((val) => (val && val.length > 0 ? val : undefined));

const optionalTrimmedString = z
	.string()
	.trim()
	.optional()
	.transform((val) => (val && val.length > 0 ? val : undefined));

export const aiProviderConfigSchema = z.object({
	baseUrl: optionalHttpUrlSchema,
	model: optionalTrimmedString,
	apiKey: optionalTrimmedString,
	mcpUrl: optionalHttpUrlSchema,
	mcpToken: optionalTrimmedString,
	enableThinking: z.boolean().optional()
});

export type AiProviderConfigInput = z.input<typeof aiProviderConfigSchema>;
export type AiProviderConfig = z.output<typeof aiProviderConfigSchema>;

export const aiChatMessageSchema = z.object({
	role: z.enum(['user', 'assistant']),
	content: z.string().trim().min(1).max(16_000)
});

export const aiChatRequestSchema = z.object({
	messages: z.array(aiChatMessageSchema).min(1).max(40),
	config: aiProviderConfigSchema.optional()
});

export const aiHealthRequestSchema = z.object({
	config: aiProviderConfigSchema.optional()
});

export const decisionProviderConfigSchema = z.object({
	apiKey: optionalTrimmedString,
	model: optionalTrimmedString
});

export type DecisionProviderConfigInput = z.input<typeof decisionProviderConfigSchema>;
export type DecisionProviderConfig = z.output<typeof decisionProviderConfigSchema>;

export const aiDecisionHealthRequestSchema = z.object({
	config: decisionProviderConfigSchema.optional()
});

export const aiSuggestFieldsRequestSchema = z.object({
	target: z.enum(['activity', 'routine']).optional().default('activity'),
	title: z.string().trim().min(2, 'Title must be at least 2 characters').max(120),
	description: z
		.string()
		.trim()
		.max(500)
		.optional()
		.transform((val) => (val && val.length > 0 ? val : undefined)),
	config: decisionProviderConfigSchema.optional()
});

export type AiSuggestFieldsRequest = z.output<typeof aiSuggestFieldsRequestSchema>;

export interface AiSuggestFieldsResponse {
	status: 'suggest' | 'abstain';
	categoryId: string | null;
	categoryName: string | null;
	categoryConfidence: number;
	focusLevel: 'LOW' | 'MEDIUM' | 'HIGH' | null;
	focusConfidence: number;
	estimatedMinutes: number | null;
	estimatedMinutesConfidence: number;
	latencyMs: number;
}

export const AI_WRITE_TOOLS = new Set([
	'start_timer',
	'stop_timer',
	'plan_tomorrow_item',
	'reschedule_item'
]);

/**
 * Only send llama.cpp-specific `chat_template_kwargs.enable_thinking` to local / private LAN
 * hosts. Strict hosted APIs (OpenAI, OpenRouter, etc.) reject unknown top-level request keys.
 */
export function shouldSendThinkingKwargs(baseUrl: string): boolean {
	try {
		const { hostname } = new URL(baseUrl);
		const host = hostname.toLowerCase();
		if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
			return true;
		}
		if (host.startsWith('192.168.') || host.startsWith('10.')) return true;
		const match172 = /^172\.(\d+)\./.exec(host);
		if (match172) {
			const octet = Number(match172[1]);
			if (octet >= 16 && octet <= 31) return true;
		}
		return host.endsWith('.local');
	} catch {
		return false;
	}
}

export type AiStreamEvent =
	| {
			type: 'tool-call';
			toolCallId: string;
			toolName: string;
			input: Record<string, unknown>;
	  }
	| {
			type: 'tool-result';
			toolCallId: string;
			toolName: string;
			isError: boolean;
			summary: string;
	  }
	| {
			type: 'text-delta';
			text: string;
	  }
	| {
			type: 'done';
			mutated: boolean;
			usage: {
				inputTokens: number;
				outputTokens: number;
			};
	  }
	| {
			type: 'error';
			message: string;
	  };
