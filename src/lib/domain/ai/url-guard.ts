/**
 * Pure URL safety validation for user-configured AI endpoints (LLM & MCP).
 *
 * Allows public HTTPS/HTTP endpoints as well as localhost and private LAN addresses
 * (needed for self-hosted llama.cpp / local MCP servers), while blocking:
 * - non-HTTP(S) protocols (file:, data:, javascript:, etc.)
 * - embedded URL credentials (http://user:pass@host)
 * - cloud metadata & link-local addresses (169.254.0.0/16, fe80::/10, metadata.google.internal)
 * - unspecified wildcard host (0.0.0.0, ::)
 */

const BLOCKED_HOSTNAMES = new Set([
	'0.0.0.0',
	'::',
	'[::]',
	'::ffff:0:0',
	'::ffff:0.0.0.0',
	'100.100.100.200',
	'metadata.google.internal',
	'metadata.goog',
	'instance-data',
	'metadata.azure.internal'
]);

function normalizeHost(hostname: string): string {
	return hostname
		.toLowerCase()
		.replace(/^\[|\]$/g, '')
		.replace(/\.+$/, '');
}

function isLinkLocalOrMetadataHost(host: string): boolean {
	if (BLOCKED_HOSTNAMES.has(host)) return true;
	// IPv4 link-local (169.254.0.0/16) — includes AWS/GCP/Azure metadata 169.254.169.254
	if (host.startsWith('169.254.')) return true;
	// IPv4-mapped, IPv4-compatible, and NAT64 IPv6 link-local addresses
	if (
		host.startsWith('::ffff:169.254.') ||
		host.startsWith('::ffff:a9fe:') ||
		host.startsWith('::169.254.') ||
		host.startsWith('::a9fe:') ||
		host.startsWith('64:ff9b::169.254.') ||
		host.startsWith('64:ff9b::a9fe:')
	) {
		return true;
	}
	// IPv6 link-local (fe80::/10) and AWS IPv6 IMDS (fd00:ec2::254)
	if (/^fe[89ab][0-9a-f]{0,2}:/.test(host) || host === 'fd00:ec2::254') return true;
	return false;
}

export interface UrlValidationResult {
	ok: boolean;
	normalized?: string;
	error?: string;
}

export function validateAiEndpointUrl(rawUrl: string): UrlValidationResult {
	const trimmed = rawUrl.trim();
	if (!trimmed) {
		return { ok: false, error: 'URL cannot be empty' };
	}
	if (trimmed.length > 512) {
		return { ok: false, error: 'URL is too long (max 512 characters)' };
	}

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return { ok: false, error: 'Must be a valid http:// or https:// URL' };
	}

	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		return { ok: false, error: 'Only http:// and https:// URLs are allowed' };
	}

	if (parsed.username || parsed.password) {
		return { ok: false, error: 'Embedded credentials in URLs are not allowed' };
	}

	const host = normalizeHost(parsed.hostname);
	if (!host || isLinkLocalOrMetadataHost(host)) {
		return { ok: false, error: 'This host is not allowed for AI endpoints' };
	}

	return {
		ok: true,
		normalized: parsed.toString().replace(/\/+$/, '')
	};
}
