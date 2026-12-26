import {
	createMcpHandler,
	hostHeaderValidationResponse,
	localhostAllowedHostnames,
	localhostAllowedOrigins,
	originValidationResponse
} from '@modelcontextprotocol/server';
import {
	validateApiToken,
	type ValidatedApiToken
} from '#lib/server/services/api-token.service.js';
import { extractRpcAuditMeta, recordMcpAudit } from './audit.js';
import { TokenBucketRateLimiter } from './rate-limit.js';
import { createTimeTrackMcpServer } from './server.js';

const DEFAULT_RATE_LIMIT_RPM = 180;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

let cachedRateLimitRpm: number | null = null;
let sharedRateLimiter: TokenBucketRateLimiter | null = null;

function getRateLimiter(): TokenBucketRateLimiter {
	const envRaw = process.env.MCP_RATE_LIMIT_RPM?.trim();
	const rpm =
		envRaw !== undefined && envRaw !== ''
			? Math.max(0, Number.parseInt(envRaw, 10) || 0)
			: DEFAULT_RATE_LIMIT_RPM;
	if (!sharedRateLimiter || cachedRateLimitRpm !== rpm) {
		cachedRateLimitRpm = rpm;
		sharedRateLimiter = new TokenBucketRateLimiter(rpm);
	}
	return sharedRateLimiter;
}

export function resetMcpRateLimiter(): void {
	sharedRateLimiter?.reset();
}

function getRequestTimeoutMs(): number {
	const raw = process.env.MCP_REQUEST_TIMEOUT_MS?.trim();
	if (!raw) return DEFAULT_REQUEST_TIMEOUT_MS;
	const parsed = Number.parseInt(raw, 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_REQUEST_TIMEOUT_MS;
}

const mcpHandler = createMcpHandler((ctx) => {
	const auth = ctx.authInfo?.extra?.timetrackAuth as ValidatedApiToken | undefined;
	if (!auth) {
		throw new Error('Missing authenticated TimeTrack context');
	}
	return createTimeTrackMcpServer(() => auth, auth.scopes);
});

function extractBearerToken(request: Request): string | null {
	const header = request.headers.get('authorization');
	if (!header) return null;
	const match = /^Bearer\s+(.+)$/i.exec(header.trim());
	return match?.[1]?.trim() || null;
}

function getAllowedHostnames(): string[] {
	const extra = process.env.MCP_ALLOWED_HOSTS?.split(',')
		.map((h) => h.trim())
		.filter(Boolean);
	return extra && extra.length > 0 ? extra : localhostAllowedHostnames();
}

function getAllowedOrigins(): string[] {
	const extra = process.env.MCP_ALLOWED_ORIGINS?.split(',')
		.map((o) => o.trim())
		.filter(Boolean);
	return extra && extra.length > 0 ? extra : localhostAllowedOrigins();
}

function unauthorizedResponse(message: string): Response {
	return Response.json(
		{ error: message },
		{
			status: 401,
			headers: {
				'WWW-Authenticate': 'Bearer realm="timetrack-mcp"'
			}
		}
	);
}

/**
 * Handles an incoming HTTP request for the TimeTrack Streamable HTTP MCP server.
 * Exported separately from Bun.serve so it can be unit-tested without opening a socket.
 */
export async function handleMcpHttpRequest(request: Request): Promise<Response> {
	const url = new URL(request.url);

	if (url.pathname === '/health' && request.method === 'GET') {
		return Response.json({ ok: true, service: 'timetrack-mcp' });
	}

	if (url.pathname !== '/mcp') {
		return Response.json({ error: 'Not Found' }, { status: 404 });
	}

	const rejected =
		hostHeaderValidationResponse(request, getAllowedHostnames()) ??
		originValidationResponse(request, getAllowedOrigins());
	if (rejected) {
		return rejected;
	}

	const rawToken = extractBearerToken(request);
	if (!rawToken) {
		return unauthorizedResponse('Missing Authorization: Bearer <token> header');
	}

	const auth = await validateApiToken(rawToken);
	if (!auth) {
		return unauthorizedResponse('Invalid, expired, or revoked API token');
	}

	const limit = getRateLimiter().consume(auth.tokenId);
	if (!limit.allowed) {
		return Response.json(
			{ error: 'Too Many Requests' },
			{
				status: 429,
				headers: {
					'Retry-After': String(limit.retryAfterSeconds)
				}
			}
		);
	}

	const startedAt = performance.now();
	let rpcMeta = null;
	if (request.method === 'POST') {
		const clonedText = await request
			.clone()
			.text()
			.catch(() => '');
		rpcMeta = extractRpcAuditMeta(clonedText);
	}

	const timeoutMs = getRequestTimeoutMs();
	let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
	const timeoutPromise = new Promise<Response>((resolve) => {
		timeoutHandle = setTimeout(() => {
			resolve(Response.json({ error: 'MCP request timed out' }, { status: 504 }));
		}, timeoutMs);
	});

	let response: Response;
	try {
		response = await Promise.race([
			mcpHandler.fetch(request, {
				authInfo: {
					token: rawToken,
					clientId: auth.user.id,
					scopes: auth.scopes,
					extra: { timetrackAuth: auth }
				}
			}),
			timeoutPromise
		]);
	} finally {
		if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
	}

	if (rpcMeta) {
		recordMcpAudit({
			ts: new Date().toISOString(),
			tokenId: auth.tokenId,
			userId: auth.user.id,
			username: auth.user.username,
			rpcMethod: rpcMeta.rpcMethod,
			...(rpcMeta.toolName ? { toolName: rpcMeta.toolName } : {}),
			...(rpcMeta.argKeys ? { argKeys: rpcMeta.argKeys } : {}),
			...(rpcMeta.argDigest ? { argDigest: rpcMeta.argDigest } : {}),
			status: response.status,
			durationMs: Math.round(performance.now() - startedAt)
		});
	}

	return response;
}

const MAX_MCP_BODY_BYTES = 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

if (import.meta.main) {
	const port = Number(process.env.MCP_PORT ?? 3001);
	const hostname = process.env.MCP_HOST ?? '127.0.0.1';
	const allowedHosts = getAllowedHostnames();
	const allowedOrigins = getAllowedOrigins();

	const server = Bun.serve({
		port,
		hostname,
		maxRequestBodySize: MAX_MCP_BODY_BYTES,
		fetch: handleMcpHttpRequest
	});

	console.error(
		`[timetrack-mcp] Streamable HTTP listening on http://${server.hostname}:${server.port}/mcp`
	);
	console.error(
		`[timetrack-mcp] Host validation: [${allowedHosts.join(', ')}] | Origin validation: [${allowedOrigins.join(', ')}]`
	);
	if (!LOOPBACK_HOSTS.has(hostname.toLowerCase())) {
		console.error(
			`[timetrack-mcp] WARNING: bound to non-loopback host "${hostname}". Put a TLS reverse proxy in front and verify MCP_ALLOWED_HOSTS / MCP_ALLOWED_ORIGINS.`
		);
	}
}
