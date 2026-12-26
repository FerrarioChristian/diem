import {
	createMcpHandler,
	hostHeaderValidationResponse,
	localhostAllowedHostnames,
	localhostAllowedOrigins,
	originValidationResponse
} from '@modelcontextprotocol/server';
import { closeDb } from '#lib/server/db/index.js';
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

const CORS_ALLOW_METHODS = 'GET, POST, DELETE, OPTIONS';
const CORS_ALLOW_HEADERS =
	'Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-Id, MCP-Protocol-Version';
const CORS_EXPOSE_HEADERS = 'Mcp-Session-Id';

function buildCorsHeaders(origin: string | null): Record<string, string> {
	if (!origin) return {};
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
		'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
		'Access-Control-Expose-Headers': CORS_EXPOSE_HEADERS,
		'Access-Control-Max-Age': '600',
		Vary: 'Origin'
	};
}

function withCorsHeaders(response: Response, origin: string | null): Response {
	if (!origin) return response;
	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Expose-Headers', CORS_EXPOSE_HEADERS);
	const existingVary = headers.get('Vary');
	if (!existingVary) {
		headers.set('Vary', 'Origin');
	} else if (!existingVary.toLowerCase().includes('origin')) {
		headers.set('Vary', `${existingVary}, Origin`);
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

function unauthorizedResponse(message: string, origin: string | null): Response {
	return Response.json(
		{ error: message },
		{
			status: 401,
			headers: {
				'WWW-Authenticate': 'Bearer realm="timetrack-mcp"',
				...buildCorsHeaders(origin)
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

	const validatedOrigin = request.headers.get('origin');

	if (request.method === 'OPTIONS') {
		return new Response(null, {
			status: 204,
			headers: buildCorsHeaders(validatedOrigin)
		});
	}

	const rawToken = extractBearerToken(request);
	if (!rawToken) {
		return unauthorizedResponse('Missing Authorization: Bearer <token> header', validatedOrigin);
	}

	const auth = await validateApiToken(rawToken);
	if (!auth) {
		return unauthorizedResponse('Invalid, expired, or revoked API token', validatedOrigin);
	}

	const limit = getRateLimiter().consume(auth.tokenId);
	if (!limit.allowed) {
		return Response.json(
			{ error: 'Too Many Requests' },
			{
				status: 429,
				headers: {
					'Retry-After': String(limit.retryAfterSeconds),
					...buildCorsHeaders(validatedOrigin)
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

	return withCorsHeaders(response, validatedOrigin);
}

const MAX_MCP_BODY_BYTES = 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

if (import.meta.main) {
	const port = Number(process.env.MCP_PORT ?? 3001);
	const hostname = process.env.MCP_HOST ?? '127.0.0.1';
	const allowedHosts = getAllowedHostnames();
	const allowedOrigins = getAllowedOrigins();
	const idleTimeoutSeconds = Math.min(
		255,
		Math.max(10, Math.ceil(getRequestTimeoutMs() / 1000) + 5)
	);

	const server = Bun.serve({
		port,
		hostname,
		idleTimeout: idleTimeoutSeconds,
		maxRequestBodySize: MAX_MCP_BODY_BYTES,
		fetch: handleMcpHttpRequest
	});

	let shuttingDown = false;
	const shutdown = async (signal: string) => {
		if (shuttingDown) return;
		shuttingDown = true;
		console.error(`[timetrack-mcp] Received ${signal}, shutting down gracefully...`);
		try {
			await server.stop();
			await closeDb();
		} catch (err) {
			console.error('[timetrack-mcp] Shutdown error:', err);
		} finally {
			process.exit(0);
		}
	};

	process.on('SIGINT', () => {
		void shutdown('SIGINT');
	});
	process.on('SIGTERM', () => {
		void shutdown('SIGTERM');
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
