import type { RunnerConfig } from '../env.js';
import type { EvalTargetSpec } from '../types.js';

export function buildRunnerAuthHeaders(apiKey: string): Record<string, string> | undefined {
	if (!apiKey || apiKey === 'local-no-key') return undefined;
	return { Authorization: `Bearer ${apiKey}` };
}

export async function fetchRunnerModelIds(runner: RunnerConfig): Promise<string[]> {
	const modelsUrl = `${runner.baseUrl.replace(/\/+$/, '')}/models`;
	const res = await fetch(modelsUrl, {
		headers: buildRunnerAuthHeaders(runner.apiKey),
		signal: AbortSignal.timeout(5000)
	});
	if (!res.ok) {
		throw new Error(`HTTP ${res.status}`);
	}
	const data = (await res.json()) as { data?: Array<{ id?: string }> };
	if (!Array.isArray(data.data)) return [];
	return data.data.map((m) => m.id).filter((id): id is string => Boolean(id));
}

export async function assertLlmReachable(
	runnerId: string,
	baseUrl: string,
	apiKey: string
): Promise<void> {
	const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
	try {
		const res = await fetch(modelsUrl, {
			headers: buildRunnerAuthHeaders(apiKey),
			signal: AbortSignal.timeout(5000)
		});
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
	} catch (err) {
		throw new Error(
			`Runner "${runnerId}" is not reachable at ${modelsUrl} (${err instanceof Error ? err.message : String(err)}).\n` +
				`Check that the server is running and reachable from this machine (and check eval/.env.eval).`,
			{ cause: err }
		);
	}
}

export interface WarmupResult {
	ok: boolean;
	durationMs: number;
	method: 'load-endpoint' | 'chat-probe';
	error?: string;
}

/**
 * Pre-loads `target.model` into VRAM outside the per-case latency/timeout budget.
 * - For `llama-server` Router Mode (`supportsUnload: true`), tries `POST /models/load` first.
 * - Falls back to a minimal 1-token `/chat/completions` probe for other OpenAI-compatible runners
 *   (e.g. Unsloth Studio, Ollama, LM Studio).
 */
export async function tryWarmupModel(
	target: EvalTargetSpec,
	timeoutMs = 180_000
): Promise<WarmupResult> {
	const t0 = performance.now();
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		...(buildRunnerAuthHeaders(target.apiKey) ?? {})
	};

	if (target.supportsUnload) {
		const rootUrl = target.baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
		try {
			const res = await fetch(`${rootUrl}/models/load`, {
				method: 'POST',
				headers,
				body: JSON.stringify({ model: target.model }),
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (res.ok) {
				return {
					ok: true,
					durationMs: Math.round(performance.now() - t0),
					method: 'load-endpoint'
				};
			}
			// 404/405 -> server does not support Router Mode /models/load; fall through to chat probe
			if (res.status !== 404 && res.status !== 405) {
				const text = await res.text().catch(() => '');
				return {
					ok: false,
					durationMs: Math.round(performance.now() - t0),
					method: 'load-endpoint',
					error: `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`
				};
			}
		} catch (err) {
			return {
				ok: false,
				durationMs: Math.round(performance.now() - t0),
				method: 'load-endpoint',
				error: err instanceof Error ? err.message : String(err)
			};
		}
	}

	const chatUrl = `${target.baseUrl.replace(/\/+$/, '')}/chat/completions`;
	try {
		const res = await fetch(chatUrl, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				model: target.model,
				messages: [{ role: 'user', content: 'hi' }],
				max_tokens: 1,
				temperature: 0
			}),
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) {
			const text = await res.text().catch(() => '');
			return {
				ok: false,
				durationMs: Math.round(performance.now() - t0),
				method: 'chat-probe',
				error: `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`
			};
		}
		return {
			ok: true,
			durationMs: Math.round(performance.now() - t0),
			method: 'chat-probe'
		};
	} catch (err) {
		return {
			ok: false,
			durationMs: Math.round(performance.now() - t0),
			method: 'chat-probe',
			error: err instanceof Error ? err.message : String(err)
		};
	}
}

/**
 * Best-effort VRAM unload for llama-server Router Mode (`POST /models/unload`).
 * Fails soft so runners that do not expose `/models/unload` never abort a benchmark.
 */
export async function tryUnloadModel(target: EvalTargetSpec): Promise<void> {
	if (!target.supportsUnload) return;
	const rootUrl = target.baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
	const unloadUrl = `${rootUrl}/models/unload`;
	try {
		const res = await fetch(unloadUrl, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(buildRunnerAuthHeaders(target.apiKey) ?? {})
			},
			body: JSON.stringify({ model: target.model }),
			signal: AbortSignal.timeout(5000)
		});
		if (res.ok) {
			console.log(`[eval] Unloaded ${target.model} from ${target.runner} to free VRAM`);
		}
	} catch {
		// Ignore if endpoint is unsupported or already unloaded
	}
}
