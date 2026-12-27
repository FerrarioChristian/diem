import { getContext, setContext } from 'svelte';
import { invalidateAll } from '$app/navigation';
import { executeRoutedCommand } from '#lib/client/ai/execute-command.js';
import { requestCommandRoute } from '#lib/client/ai/intent-router.js';
import * as m from '#lib/paraglide/messages.js';
import type { AiSettingsPatchInput, AiStreamEvent, UserAiSettingsView } from '#lib/schemas/ai.js';

const LEGACY_STORAGE_KEY = 'timetrack.ai.settings.v1';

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
	escalatedFromSystem1?: {
		latencyMs: number;
		reason: string;
	};
	usage?: {
		inputTokens: number;
		outputTokens: number;
	};
}

export const EMPTY_AI_SETTINGS_VIEW: UserAiSettingsView = {
	llm: {
		useCustom: false,
		baseUrl: '',
		model: '',
		enableThinking: false,
		hasApiKey: false
	},
	mcp: {
		useCustomUrl: false,
		url: '',
		hasToken: false,
		tokenPrefix: null
	},
	decision: {
		useCustom: false,
		model: '',
		hasApiKey: false
	},
	serverDefaults: {
		llmBaseUrl: '',
		llmModel: '',
		mcpUrl: '',
		hasDecisionDefault: false,
		decisionModel: ''
	}
};

function clearLegacyPlaintextStorage() {
	if (typeof window === 'undefined') return;
	try {
		localStorage.removeItem(LEGACY_STORAGE_KEY);
	} catch {
		// Ignore storage access errors
	}
}

function makeId(): string {
	return typeof crypto !== 'undefined' && 'randomUUID' in crypto
		? crypto.randomUUID()
		: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

class AiAssistantStore {
	sheetOpen = $state(false);
	settings = $state<UserAiSettingsView>({ ...EMPTY_AI_SETTINGS_VIEW });
	messages = $state<AiChatMessage[]>([]);
	isStreaming = $state(false);
	isRouting = $state(false);

	private abortController: AbortController | null = null;

	constructor(initialSettings?: UserAiSettingsView) {
		if (initialSettings) {
			this.settings = initialSettings;
		}
		clearLegacyPlaintextStorage();
	}

	hydrateSettings(view: UserAiSettingsView) {
		this.settings = view;
	}

	openSheet() {
		this.sheetOpen = true;
	}

	closeSheet() {
		this.sheetOpen = false;
	}

	async saveSettings(patch: AiSettingsPatchInput): Promise<UserAiSettingsView> {
		const res = await fetch('/api/ai/settings', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(patch)
		});
		const data = (await res.json().catch(() => null)) as
			(UserAiSettingsView & { error?: undefined }) | { error?: string } | null;

		if (!res.ok) {
			throw new Error(data?.error ?? `HTTP ${res.status}`);
		}
		if (!data || !('llm' in data)) {
			throw new Error(m.ai_settings_unexpected_response());
		}
		this.settings = data;
		return data;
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

	/**
	 * Entry point for natural-language commands submitted from `Cmd+K` (Command Palette).
	 * Attempts fast System 1 routing when a Decision Model key is available; executes simple
	 * timer commands natively via `timerFlow`, or transparently escalates to System 2.
	 */
	async submitCommandFromPalette(rawPrompt: string): Promise<void> {
		const prompt = rawPrompt.trim();
		if (!prompt) return;

		const hasDecisionBackend =
			this.settings.decision.hasApiKey || this.settings.serverDefaults.hasDecisionDefault;
		if (!hasDecisionBackend) {
			await this.submitPrompt(prompt);
			return;
		}

		this.isRouting = true;
		let routeResult;
		try {
			routeResult = await requestCommandRoute(prompt);
		} finally {
			this.isRouting = false;
		}

		if (routeResult.outcome === 'execute') {
			await executeRoutedCommand({
				action: routeResult.action,
				latencyMs: routeResult.latencyMs,
				originalPrompt: prompt,
				onEscalateToSystem2: (p) =>
					void this.submitPrompt(p, {
						traceId: routeResult.traceId,
						parentSpanId: routeResult.spanId
					})
			});
			return;
		}

		const showEscalationBadge =
			routeResult.reason !== 'decision_unconfigured' && routeResult.reason !== 'provider_error';
		await this.submitPrompt(prompt, {
			traceId: routeResult.traceId,
			parentSpanId: routeResult.spanId,
			...(showEscalationBadge
				? {
						escalatedFromSystem1: {
							latencyMs: routeResult.latencyMs,
							reason: routeResult.reason
						}
					}
				: {})
		});
	}

	async submitPrompt(
		rawPrompt: string,
		opts?: {
			traceId?: string;
			parentSpanId?: string;
			escalatedFromSystem1?: { latencyMs: number; reason: string };
		}
	): Promise<void> {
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
			pending: true,
			escalatedFromSystem1: opts?.escalatedFromSystem1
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
					...(opts?.traceId ? { traceId: opts.traceId } : {}),
					...(opts?.parentSpanId ? { parentSpanId: opts.parentSpanId } : {})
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
					target.error = m.ai_empty_stream_error();
					target.pending = false;
				}
				return;
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';
			let shouldInvalidate = false;

			const processLine = (line: string) => {
				const trimmed = line.trim();
				if (!trimmed) return;
				let event: AiStreamEvent;
				try {
					event = JSON.parse(trimmed) as AiStreamEvent;
				} catch {
					return;
				}
				const target = getAssistant();
				if (!target) return;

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
			};

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';

				for (const line of lines) {
					processLine(line);
				}
			}

			buffer += decoder.decode();
			if (buffer.trim()) {
				for (const line of buffer.split('\n')) {
					processLine(line);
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
				this.isStreaming = false;
			}
		}
	}
}

const AI_ASSISTANT_CONTEXT_KEY = Symbol('timetrack.aiAssistant');

export function createAiAssistantContext(initialSettings: UserAiSettingsView): AiAssistantStore {
	const store = new AiAssistantStore(initialSettings);
	setContext(AI_ASSISTANT_CONTEXT_KEY, store);
	return store;
}

export function useAiAssistant(): AiAssistantStore {
	const store = getContext<AiAssistantStore | undefined>(AI_ASSISTANT_CONTEXT_KEY);
	if (!store) {
		throw new Error('useAiAssistant() must be called inside (app)/+layout.svelte');
	}
	return store;
}
