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
import { createTimeTrackMcpServer } from './server.js';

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

	return mcpHandler.fetch(request, {
		authInfo: {
			token: rawToken,
			clientId: auth.user.id,
			scopes: auth.scopes,
			extra: { timetrackAuth: auth }
		}
	});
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
