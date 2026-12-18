import { describe, expect, test } from 'bun:test';
import {
	aiChatRequestSchema,
	aiProviderConfigSchema,
	shouldSendThinkingKwargs
} from '#lib/schemas/ai.js';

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

	test('validates chat request requires at least one non-empty message', () => {
		expect(aiChatRequestSchema.safeParse({ messages: [] }).success).toBe(false);
		expect(
			aiChatRequestSchema.safeParse({
				messages: [{ role: 'user', content: 'Cosa devo fare oggi?' }]
			}).success
		).toBe(true);
	});

	test('sends thinking kwargs only to local and private LAN hosts', () => {
		expect(shouldSendThinkingKwargs('http://127.0.0.1:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://localhost:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://192.168.0.3:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://10.0.0.5:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://172.20.1.4:8080/v1')).toBe(true);
		expect(shouldSendThinkingKwargs('http://macmini.local:8080/v1')).toBe(true);

		expect(shouldSendThinkingKwargs('https://api.openai.com/v1')).toBe(false);
		expect(shouldSendThinkingKwargs('https://openrouter.ai/api/v1')).toBe(false);
		expect(
			shouldSendThinkingKwargs('https://generativelanguage.googleapis.com/v1beta/openai')
		).toBe(false);
		expect(shouldSendThinkingKwargs('not-a-url')).toBe(false);
	});
});
