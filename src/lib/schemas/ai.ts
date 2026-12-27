import { z } from 'zod';
import { validateAiEndpointUrl } from '#lib/domain/ai/url-guard.js';
import type { IntentEscalationReason, IntentRouterAction } from '#lib/domain/ai/intent-router.js';

const optionalSafeHttpUrlSchema = z
	.string()
	.trim()
	.max(512, 'URL is too long (max 512 characters)')
	.superRefine((val, ctx) => {
		if (!val) return;
		const res = validateAiEndpointUrl(val);
		if (!res.ok) {
			ctx.addIssue({
				code: 'custom',
				message: res.error ?? 'Invalid URL'
			});
		}
	})
	.optional()
	.transform((val) => {
		if (!val) return undefined;
		const res = validateAiEndpointUrl(val);
		return res.normalized ?? val;
	});

const optionalTrimmedString = (maxLength: number) =>
	z
		.string()
		.trim()
		.max(maxLength, `Value is too long (max ${maxLength} characters)`)
		.optional()
		.transform((val) => (val && val.length > 0 ? val : undefined));

export const aiProviderConfigSchema = z.object({
	useCustom: z.boolean().optional(),
	baseUrl: optionalSafeHttpUrlSchema,
	model: optionalTrimmedString(120),
	apiKey: optionalTrimmedString(512),
	useCustomMcpUrl: z.boolean().optional(),
	mcpUrl: optionalSafeHttpUrlSchema,
	mcpToken: optionalTrimmedString(512),
	enableThinking: z.boolean().optional()
});

export type AiProviderConfigInput = z.input<typeof aiProviderConfigSchema>;
export type AiProviderConfig = z.output<typeof aiProviderConfigSchema>;

export const decisionProviderConfigSchema = z.object({
	useCustom: z.boolean().optional(),
	apiKey: optionalTrimmedString(512),
	model: optionalTrimmedString(120)
});

export type DecisionProviderConfigInput = z.input<typeof decisionProviderConfigSchema>;
export type DecisionProviderConfig = z.output<typeof decisionProviderConfigSchema>;

const optionalPatchUrlSchema = z
	.string()
	.trim()
	.max(512, 'URL is too long (max 512 characters)')
	.superRefine((val, ctx) => {
		if (!val) return;
		const res = validateAiEndpointUrl(val);
		if (!res.ok) {
			ctx.addIssue({
				code: 'custom',
				message: res.error ?? 'Invalid URL'
			});
		}
	})
	.transform((val) => {
		if (!val) return null;
		const res = validateAiEndpointUrl(val);
		return res.normalized ?? val;
	})
	.optional();

const optionalPatchTextSchema = (maxLength: number) =>
	z
		.string()
		.trim()
		.max(maxLength, `Value is too long (max ${maxLength} characters)`)
		.transform((val) => (val.length > 0 ? val : null))
		.optional();

const optionalPatchSecretSchema = z
	.string()
	.trim()
	.max(512, 'Value is too long (max 512 characters)')
	.transform((val) => (val.length > 0 ? val : undefined))
	.optional();

export const aiSettingsPatchSchema = z.discriminatedUnion('section', [
	z.object({
		section: z.literal('llm'),
		useCustom: z.boolean().optional(),
		baseUrl: optionalPatchUrlSchema,
		model: optionalPatchTextSchema(120),
		apiKey: optionalPatchSecretSchema,
		clearApiKey: z.boolean().optional(),
		enableThinking: z.boolean().optional(),
		reset: z.boolean().optional()
	}),
	z.object({
		section: z.literal('mcp'),
		useCustomUrl: z.boolean().optional(),
		url: optionalPatchUrlSchema,
		token: optionalPatchSecretSchema,
		clearToken: z.boolean().optional(),
		reset: z.boolean().optional()
	}),
	z.object({
		section: z.literal('decision'),
		useCustom: z.boolean().optional(),
		model: optionalPatchTextSchema(120),
		apiKey: optionalPatchSecretSchema,
		clearApiKey: z.boolean().optional(),
		reset: z.boolean().optional()
	})
]);

export type AiSettingsPatchInput = z.input<typeof aiSettingsPatchSchema>;
export type AiSettingsPatch = z.output<typeof aiSettingsPatchSchema>;

/**
 * Non-sensitive view of a user's persisted AI settings returned to the browser.
 * Secrets are never sent back in plaintext after saving.
 */
export interface UserAiSettingsView {
	llm: {
		useCustom: boolean;
		baseUrl: string;
		model: string;
		enableThinking: boolean;
		hasApiKey: boolean;
		decryptionFailed?: boolean;
	};
	mcp: {
		useCustomUrl: boolean;
		url: string;
		hasToken: boolean;
		tokenPrefix: string | null;
		decryptionFailed?: boolean;
	};
	decision: {
		useCustom: boolean;
		model: string;
		hasApiKey: boolean;
		decryptionFailed?: boolean;
	};
	serverDefaults: {
		llmBaseUrl: string;
		llmModel: string;
		mcpUrl: string;
		hasDecisionDefault: boolean;
		decisionModel: string;
	};
}

export const aiChatMessageSchema = z.object({
	role: z.enum(['user', 'assistant']),
	content: z.string().trim().min(1).max(16_000)
});

const w3cTraceIdSchema = z
	.string()
	.regex(/^[0-9a-f]{32}$/, 'Invalid traceId')
	.optional();

const w3cSpanIdSchema = z
	.string()
	.regex(/^[0-9a-f]{16}$/, 'Invalid spanId')
	.optional();

export const aiChatRequestSchema = z.object({
	messages: z
		.array(aiChatMessageSchema)
		.min(1)
		.max(40)
		.refine(
			(msgs) => msgs.reduce((sum, msg) => sum + msg.content.length, 0) <= 65_536,
			'Conversation exceeds maximum allowed size (64 KB)'
		),
	traceId: w3cTraceIdSchema,
	parentSpanId: w3cSpanIdSchema
});

export const aiHealthRequestSchema = z.object({
	scope: z.enum(['llm', 'mcp', 'all']).optional().default('all'),
	override: aiProviderConfigSchema.optional()
});

export const aiDecisionHealthRequestSchema = z.object({
	override: decisionProviderConfigSchema.optional()
});

export const aiSuggestFieldsRequestSchema = z.object({
	target: z.enum(['activity', 'routine']).optional().default('activity'),
	title: z.string().trim().min(2, 'Title must be at least 2 characters').max(120),
	description: z
		.string()
		.trim()
		.max(500)
		.optional()
		.transform((val) => (val && val.length > 0 ? val : undefined))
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

export const aiRouteCommandRequestSchema = z.object({
	prompt: z.string().trim().min(1, 'Prompt cannot be empty').max(1_000)
});

export type AiRouteCommandRequest = z.output<typeof aiRouteCommandRequestSchema>;

export type AiRouteCommandResponse =
	| {
			outcome: 'execute';
			action: IntentRouterAction;
			confidence: number;
			latencyMs: number;
			traceId?: string;
			spanId?: string;
	  }
	| {
			outcome: 'escalate';
			reason: IntentEscalationReason;
			resolvedIntent?: string;
			confidence?: number;
			latencyMs: number;
			traceId?: string;
			spanId?: string;
	  };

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
		if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
			return true;
		}
		const match172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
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
