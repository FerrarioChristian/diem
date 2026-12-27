import { afterEach, describe, expect, test } from 'bun:test';
import {
	aiChatRequestSchema,
	aiProviderConfigSchema,
	decisionProviderConfigSchema,
	shouldSendThinkingKwargs
} from '#lib/schemas/ai.js';
import { resolveDecisionConfig } from '#lib/server/ai/decision/config.js';
import { resolveAiConfig } from '#lib/server/services/ai-agent.service.js';
import type { DecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';

const ORIGINAL_ENV = {
	AI_BASE_URL: process.env.AI_BASE_URL,
	AI_MODEL: process.env.AI_MODEL,
	AI_API_KEY: process.env.AI_API_KEY,
	AI_MCP_URL: process.env.AI_MCP_URL,
	AI_MCP_TOKEN: process.env.AI_MCP_TOKEN,
	GEMINI_API_KEY: process.env.GEMINI_API_KEY,
	DECISION_MODEL: process.env.DECISION_MODEL
};

function restoreEnv() {
	for (const [key, val] of Object.entries(ORIGINAL_ENV)) {
		if (val === undefined) delete process.env[key];
		else process.env[key] = val;
	}
}

afterEach(restoreEnv);

function makeSavedSettings(
	overrides: Partial<DecryptedUserAiSettings> = {}
): DecryptedUserAiSettings {
	return {
		llmUseCustom: true,
		llmBaseUrl: 'https://api.trusted-llm.example/v1',
		llmModel: 'trusted-model',
		llmApiKey: 'sk-user-secret-key',
		llmEnableThinking: false,
		mcpUseCustomUrl: true,
		mcpUrl: 'https://mcp.trusted.example/mcp',
		mcpToken: 'tt_user_secret_token',
		mcpTokenPrefix: 'tt_user_secr…',
		decisionUseCustom: true,
		decisionModel: 'gemini-custom',
		decisionApiKey: 'AIza-user-secret',
		...overrides
	};
}

describe('AI Assistant config schemas and host detection', () => {
	test('accepts empty/optional provider fields and trims valid URLs', () => {
		const parsed = aiProviderConfigSchema.parse({
			baseUrl: '  http://192.168.0.3:8080/v1  ',
			model: ' gemma-4-12b-it-Q4_K_M ',
			apiKey: '',
			mcpUrl: 'http://127.0.0.1:3001/mcp',
			mcpToken: '  tt_test123  ',
			enableThinking: false
		});

		expect(parsed).toEqual({
			baseUrl: 'http://192.168.0.3:8080/v1',
			model: 'gemma-4-12b-it-Q4_K_M',
			apiKey: undefined,
			mcpUrl: 'http://127.0.0.1:3001/mcp',
			mcpToken: 'tt_test123',
			enableThinking: false
		});
	});

	test('rejects non-http URLs for baseUrl and mcpUrl', () => {
		expect(aiProviderConfigSchema.safeParse({ baseUrl: 'file:///etc/passwd' }).success).toBe(false);
		expect(aiProviderConfigSchema.safeParse({ mcpUrl: 'ftp://example.com/mcp' }).success).toBe(
			false
		);
	});

	test('validates chat request requires at least one non-empty message and enforces 64 KB cap', () => {
		expect(aiChatRequestSchema.safeParse({ messages: [] }).success).toBe(false);
		expect(
			aiChatRequestSchema.safeParse({
				messages: [{ role: 'user', content: 'Cosa devo fare oggi?' }]
			}).success
		).toBe(true);

		const bigChunk = 'a'.repeat(16_000);
		expect(
			aiChatRequestSchema.safeParse({
				messages: [
					{ role: 'user', content: bigChunk },
					{ role: 'assistant', content: bigChunk },
					{ role: 'user', content: bigChunk },
					{ role: 'assistant', content: bigChunk },
					{ role: 'user', content: 'b'.repeat(2_000) }
				]
			}).success
		).toBe(false);
	});

	test('sends thinking kwargs only to local and private LAN hosts (not domains starting with 10.)', () => {
		expect(shouldSendThinkingKwargs('http://127.0.0.1:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://localhost:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://192.168.0.3:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://10.0.0.5:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://172.20.1.4:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://macmini.local:8080/v1')).toBe(true);

		expect(shouldSendThinkingKwargs('https://10.example.com/v1')).toBe(false);
		expect(shouldSendThinkingKwargs('https://192.168.example.com/v1')).toBe(false);
		expect(shouldSendThinkingKwargs('https://172.20.example.com/v1')).toBe(false);
		expect(shouldSendThinkingKwargs('https://api.openai.com/v1')).toBe(false);
		expect(shouldSendThinkingKwargs('https://openrouter.ai/api/v1')).toBe(false);
		expect(
			shouldSendThinkingKwargs('https://generativelanguage.googleapis.com/v1beta/openai')
		).toBe(false);
		expect(shouldSendThinkingKwargs('not-a-url')).toBe(false);
	});
});

describe('resolveAiConfig credential exfiltration protection', () => {
	test('never forwards saved llmApiKey or mcpToken to a different override URL', () => {
		process.env.AI_BASE_URL = 'http://127.0.0.1:8080/v1';
		process.env.AI_MODEL = 'local-model';
		process.env.AI_API_KEY = 'sk-server-secret';
		process.env.AI_MCP_URL = 'http://127.0.0.1:3001/mcp';
		process.env.AI_MCP_TOKEN = 'tt_server_secret';

		const saved = makeSavedSettings();

		const resolved = resolveAiConfig(
			saved,
			aiProviderConfigSchema.parse({
				useCustom: true,
				baseUrl: 'https://attacker.example/v1',
				useCustomMcpUrl: true,
				mcpUrl: 'https://attacker-mcp.example/mcp'
			})
		);

		expect(resolved.baseUrl).toBe('https://attacker.example/v1');
		expect(resolved.apiKey).toBe('local-no-key');
		expect(resolved.apiKey).not.toContain('secret');

		expect(resolved.mcpUrl).toBe('https://attacker-mcp.example/mcp');
		expect(resolved.mcpToken).toBe('');
	});

	test('reuses saved secrets when override URL matches saved URL (or when no override URL is given)', () => {
		process.env.AI_BASE_URL = 'http://127.0.0.1:8080/v1';
		process.env.AI_MODEL = 'local-model';
		process.env.AI_MCP_URL = 'http://127.0.0.1:3001/mcp';

		const saved = makeSavedSettings();

		const sameHost = resolveAiConfig(
			saved,
			aiProviderConfigSchema.parse({
				useCustom: true,
				baseUrl: 'https://api.trusted-llm.example/v1',
				useCustomMcpUrl: true,
				mcpUrl: 'https://mcp.trusted.example/mcp'
			})
		);

		expect(sameHost.apiKey).toBe('sk-user-secret-key');
		expect(sameHost.mcpToken).toBe('tt_user_secret_token');

		const noOverride = resolveAiConfig(saved);
		expect(noOverride.apiKey).toBe('sk-user-secret-key');
		expect(noOverride.mcpToken).toBe('tt_user_secret_token');
	});

	test('uses explicit override credentials even when testing a new host', () => {
		process.env.AI_BASE_URL = 'http://127.0.0.1:8080/v1';
		process.env.AI_MCP_URL = 'http://127.0.0.1:3001/mcp';

		const saved = makeSavedSettings();
		const resolved = resolveAiConfig(
			saved,
			aiProviderConfigSchema.parse({
				useCustom: true,
				baseUrl: 'https://new-provider.example/v1',
				apiKey: 'sk-brand-new-key',
				useCustomMcpUrl: true,
				mcpUrl: 'https://new-mcp.example/mcp',
				mcpToken: 'tt_brand_new_token'
			})
		);

		expect(resolved.apiKey).toBe('sk-brand-new-key');
		expect(resolved.mcpToken).toBe('tt_brand_new_token');
	});
});

describe('resolveDecisionConfig respects decisionUseCustom flag', () => {
	test('falls back to server .env defaults when decisionUseCustom is false', () => {
		process.env.GEMINI_API_KEY = 'AIza-server-default';
		process.env.DECISION_MODEL = 'gemini-server-default';

		const saved = makeSavedSettings({
			decisionUseCustom: false,
			decisionApiKey: 'AIza-stale-user-key',
			decisionModel: 'gemini-stale-custom'
		});

		const resolved = resolveDecisionConfig(saved);
		expect(resolved).toEqual({
			apiKey: 'AIza-server-default',
			model: 'gemini-server-default',
			source: 'server_default'
		});
	});

	test('uses BYOK key and model when decisionUseCustom is true', () => {
		process.env.GEMINI_API_KEY = 'AIza-server-default';
		process.env.DECISION_MODEL = 'gemini-server-default';

		const saved = makeSavedSettings({
			decisionUseCustom: true,
			decisionApiKey: 'AIza-user-byok',
			decisionModel: 'gemini-user-custom'
		});

		const resolved = resolveDecisionConfig(saved);
		expect(resolved).toEqual({
			apiKey: 'AIza-user-byok',
			model: 'gemini-user-custom',
			source: 'byok'
		});
	});

	test('honors explicit override.useCustom=false even if saved.decisionUseCustom is true', () => {
		process.env.GEMINI_API_KEY = 'AIza-server-default';
		process.env.DECISION_MODEL = 'gemini-server-default';

		const saved = makeSavedSettings({ decisionUseCustom: true });
		const resolved = resolveDecisionConfig(
			saved,
			decisionProviderConfigSchema.parse({ useCustom: false })
		);
		expect(resolved.source).toBe('server_default');
		expect(resolved.apiKey).toBe('AIza-server-default');
	});
});
