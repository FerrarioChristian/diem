import { invalidateAll } from '$app/navigation';
import type { AiStreamEvent } from '#lib/schemas/ai.js';

const isBrowser = typeof window !== 'undefined';

export interface AiClientSettings {
	useCustomConfig: boolean;
	useCustomMcpUrl: boolean;
	useCustomDecisionConfig: boolean;
	baseUrl: string;
	model: string;
	apiKey: string;
	mcpUrl: string;
	mcpToken: string;
	enableThinking: boolean;
	decisionApiKey: string;
	decisionModel: string;
}

export interface AiToolCallEntry {
	toolCallId: string;
	toolName: string;
	input: Record<string, unknown>;
	status: 'running' | 'ok' | 'error';
	summary?: string;
}

export interface AiChatMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	toolCalls: AiToolCallEntry[];
	error?: string;
	pending?: boolean;
	usage?: {
		inputTokens: number;
		outputTokens: number;
	};
}

const STORAGE_KEY = 'timetrack.ai.settings.v1';

export const DEFAULT_AI_CLIENT_SETTINGS: AiClientSettings = {
	useCustomConfig: false,
	useCustomMcpUrl: false,
	useCustomDecisionConfig: false,
	baseUrl: '',
	model: '',
	apiKey: '',
	mcpUrl: '',
	mcpToken: '',
	enableThinking: false,
	decisionApiKey: '',
	decisionModel: ''
};

function loadInitialSettings(): AiClientSettings {
	if (!isBrowser) return { ...DEFAULT_AI_CLIENT_SETTINGS };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { ...DEFAULT_AI_CLIENT_SETTINGS };
		const parsed = JSON.parse(raw) as Partial<AiClientSettings>;
		const hasCustomLlm = Boolean(parsed.baseUrl || parsed.model || parsed.apiKey);
		const hasCustomMcp = Boolean(parsed.mcpUrl);
		const hasCustomDecision = Boolean(parsed.decisionApiKey || parsed.decisionModel);
		return {
			useCustomConfig:
				typeof parsed.useCustomConfig === 'boolean' ? parsed.useCustomConfig : hasCustomLlm,
			useCustomMcpUrl:
				typeof parsed.useCustomMcpUrl === 'boolean' ? parsed.useCustomMcpUrl : hasCustomMcp,
			useCustomDecisionConfig:
				typeof parsed.useCustomDecisionConfig === 'boolean'
					? parsed.useCustomDecisionConfig
					: hasCustomDecision,
			baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
			model: typeof parsed.model === 'string' ? parsed.model : '',
			apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
			mcpUrl: typeof parsed.mcpUrl === 'string' ? parsed.mcpUrl : '',
			mcpToken: typeof parsed.mcpToken === 'string' ? parsed.mcpToken : '',
			enableThinking: Boolean(parsed.enableThinking),
			decisionApiKey: typeof parsed.decisionApiKey === 'string' ? parsed.decisionApiKey : '',
			decisionModel: typeof parsed.decisionModel === 'string' ? parsed.decisionModel : ''
		};
	} catch {
		return { ...DEFAULT_AI_CLIENT_SETTINGS };
	}
}

function makeId(): string {
	return typeof crypto !== 'undefined' && 'randomUUID' in crypto
		? crypto.randomUUID()
		: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

class AiAssistantStore {
	sheetOpen = $state(false);
	settings = $state<AiClientSettings>(loadInitialSettings());
	messages = $state<AiChatMessage[]>([]);
	isStreaming = $state(false);

	private abortController: AbortController | null = null;

	private persistSettings() {
		if (!isBrowser) return;
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
		} catch {
			// Ignore storage quota errors
		}
	}

	openSheet() {
		this.sheetOpen = true;
	}

	closeSheet() {
		this.sheetOpen = false;
	}

	updateSettings(next: Partial<AiClientSettings>) {
		this.settings = { ...this.settings, ...next };
		this.persistSettings();
	}

	setMcpToken(token: string) {
		this.updateSettings({ mcpToken: token.trim() });
	}

	resetSettings() {
		this.settings = { ...DEFAULT_AI_CLIENT_SETTINGS };
		this.persistSettings();
	}

	abort() {
		if (this.abortController) {
			this.abortController.abort();
			this.abortController = null;
		}
		this.isStreaming = false;
		const last = this.messages.at(-1);
		if (last && last.role === 'assistant' && last.pending) {
			last.pending = false;
		}
	}

	clearConversation() {
		this.abort();
		this.messages = [];
	}

	getRequestConfig() {
		return {
			...(this.settings.useCustomConfig
				? {
						baseUrl: this.settings.baseUrl || undefined,
						model: this.settings.model || undefined,
						apiKey: this.settings.apiKey || undefined,
						enableThinking: this.settings.enableThinking
					}
				: {}),
			...(this.settings.useCustomMcpUrl ? { mcpUrl: this.settings.mcpUrl || undefined } : {}),
			mcpToken: this.settings.mcpToken || undefined
		};
	}

	getDecisionRequestConfig() {
		const apiKey = this.settings.decisionApiKey.trim() || undefined;
		const model = this.settings.decisionModel.trim() || undefined;
		if (!apiKey && !model) return undefined;
		return { apiKey, model };
	}

	async submitPrompt(rawPrompt: string): Promise<void> {
		const prompt = rawPrompt.trim();
		if (!prompt) return;

		this.sheetOpen = true;
		if (this.isStreaming) {
			this.abort();
		}

		const userMsg: AiChatMessage = {
			id: makeId(),
			role: 'user',
			content: prompt,
			toolCalls: []
		};
		const assistantId = makeId();
		const assistantMsg: AiChatMessage = {
			id: assistantId,
			role: 'assistant',
			content: '',
			toolCalls: [],
			pending: true
		};

		const historyPayload = [
			...this.messages
				.filter((msg) => !msg.error && msg.content.trim().length > 0)
				.map((msg) => ({ role: msg.role, content: msg.content })),
			{ role: 'user' as const, content: prompt }
		];

		this.messages = [...this.messages, userMsg, assistantMsg];
		this.isStreaming = true;

		const controller = new AbortController();
		this.abortController = controller;

		const getAssistant = () => this.messages.find((msg) => msg.id === assistantId);

		try {
			const res = await fetch('/api/ai/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					messages: historyPayload,
					config: this.getRequestConfig()
				}),
				signal: controller.signal
			});

			if (!res.ok) {
				const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
				const target = getAssistant();
				if (target) {
					target.error = errJson?.error ?? `HTTP ${res.status}`;
					target.pending = false;
				}
				return;
			}

			if (!res.body) {
				const target = getAssistant();
				if (target) {
					target.error = 'Empty response stream from server';
					target.pending = false;
				}
				return;
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';
			let shouldInvalidate = false;

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';

				for (const line of lines) {
					const trimmed = line.trim();
					if (!trimmed) continue;
					let event: AiStreamEvent;
					try {
						event = JSON.parse(trimmed) as AiStreamEvent;
					} catch {
						continue;
					}
					const target = getAssistant();
					if (!target) continue;

					if (event.type === 'text-delta') {
						target.content += event.text;
					} else if (event.type === 'tool-call') {
						target.toolCalls.push({
							toolCallId: event.toolCallId,
							toolName: event.toolName,
							input: event.input,
							status: 'running'
						});
					} else if (event.type === 'tool-result') {
						const entry = target.toolCalls.find((tc) => tc.toolCallId === event.toolCallId);
						if (entry) {
							entry.status = event.isError ? 'error' : 'ok';
							entry.summary = event.summary;
						}
					} else if (event.type === 'error') {
						target.error = event.message;
					} else if (event.type === 'done') {
						target.usage = event.usage;
						if (event.mutated) shouldInvalidate = true;
					}
				}
			}

			const target = getAssistant();
			if (target) {
				target.pending = false;
			}

			if (shouldInvalidate) {
				await invalidateAll();
			}
		} catch (err) {
			if (controller.signal.aborted) return;
			const target = getAssistant();
			if (target) {
				target.error = err instanceof Error ? err.message : String(err);
				target.pending = false;
			}
		} finally {
			if (this.abortController === controller) {
				this.abortController = null;
			}
			this.isStreaming = false;
		}
	}
}

export const aiAssistant = new AiAssistantStore();
