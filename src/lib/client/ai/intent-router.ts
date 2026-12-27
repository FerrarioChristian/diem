import type { AiRouteCommandResponse } from '#lib/schemas/ai.js';

const ROUTER_TIMEOUT_MS = 4_000;

/**
 * Calls the server-side System 1 Intent Router (`POST /api/ai/route-command`).
 * Fail-open by design: network errors, timeouts, or unexpected responses return
 * `{ outcome: 'escalate', reason: 'provider_error' }` so System 2 seamlessly takes over.
 */
export async function requestCommandRoute(prompt: string): Promise<AiRouteCommandResponse> {
	const startedAt = performance.now();
	try {
		const response = await fetch('/api/ai/route-command', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ prompt }),
			signal: AbortSignal.timeout(ROUTER_TIMEOUT_MS)
		});

		if (!response.ok) {
			return {
				outcome: 'escalate',
				reason: 'provider_error',
				latencyMs: Math.round(performance.now() - startedAt)
			};
		}

		const payload = (await response.json().catch(() => null)) as AiRouteCommandResponse | null;
		if (!payload || (payload.outcome !== 'execute' && payload.outcome !== 'escalate')) {
			return {
				outcome: 'escalate',
				reason: 'provider_error',
				latencyMs: Math.round(performance.now() - startedAt)
			};
		}

		return payload;
	} catch {
		return {
			outcome: 'escalate',
			reason: 'provider_error',
			latencyMs: Math.round(performance.now() - startedAt)
		};
	}
}
