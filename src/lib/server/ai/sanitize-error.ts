/**
 * Sanitizes upstream AI / MCP error messages before returning them to the browser
 * so that API keys, Bearer tokens, or oversized upstream HTML responses are never leaked.
 */

const SECRET_PATTERNS: RegExp[] = [
	/Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
	/tt_pat_[A-Za-z0-9_-]+/g,
	/AIza[0-9A-Za-z_-]{20,}/g,
	/AQ\.[0-9A-Za-z_-]{20,}/g,
	/sk-[A-Za-z0-9_-]{16,}/g,
	/([?&](?:key|api_key|token)=)[^&\s]+/gi
];

const MAX_ERROR_LENGTH = 280;

export function sanitizeUpstreamError(
	err: unknown,
	fallback = 'Upstream AI request failed'
): string {
	const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
	let cleaned = raw.replace(/\s+/g, ' ').trim();
	if (!cleaned) return fallback;

	for (const pattern of SECRET_PATTERNS) {
		cleaned = cleaned.replace(pattern, (match, group1?: string) =>
			(typeof group1 === 'string' && group1.startsWith('?')) ||
			(typeof group1 === 'string' && group1.startsWith('&'))
				? `${group1}[REDACTED]`
				: '[REDACTED]'
		);
	}

	if (cleaned.length > MAX_ERROR_LENGTH) {
		return `${cleaned.slice(0, MAX_ERROR_LENGTH)}…`;
	}
	return cleaned;
}
