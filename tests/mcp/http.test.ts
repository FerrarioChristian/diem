import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { apiTokens } from '#lib/server/db/schema.js';
import { createApiToken, revokeApiToken } from '#lib/server/services/api-token.service.js';
import { extractRpcAuditMeta, recordMcpAudit } from '../../mcp/audit.js';
import { handleMcpHttpRequest, resetMcpRateLimiter } from '../../mcp/http.js';
import { TokenBucketRateLimiter } from '../../mcp/rate-limit.js';
import { getDemoUser } from './helpers.js';

async function getDemoUserId(): Promise<string> {
	return (await getDemoUser()).id;
}

describe('TimeTrack MCP Streamable HTTP handler', () => {
	it('returns 200 on GET /health and 401 when Bearer token is missing', async () => {
		const healthRes = await handleMcpHttpRequest(new Request('http://127.0.0.1:3001/health'));
		expect(healthRes.status).toBe(200);
		expect(await healthRes.json()).toEqual({ ok: true, service: 'timetrack-mcp' });

		const unauthRes = await handleMcpHttpRequest(
			new Request('http://127.0.0.1:3001/mcp', {
				method: 'POST',
				headers: {
					host: '127.0.0.1:3001',
					'content-type': 'application/json',
					accept: 'application/json, text/event-stream'
				},
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
			})
		);
		expect(unauthRes.status).toBe(401);
		expect(unauthRes.headers.get('www-authenticate')).toContain('Bearer');
	});

	it('rejects requests with a disallowed Host or Origin header (DNS rebinding guard)', async () => {
		const badHostRes = await handleMcpHttpRequest(
			new Request('http://127.0.0.1:3001/mcp', {
				method: 'POST',
				headers: {
					host: 'evil.attacker.example:3001',
					'content-type': 'application/json'
				},
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
			})
		);
		expect(badHostRes.status).toBe(403);

		const badOriginRes = await handleMcpHttpRequest(
			new Request('http://127.0.0.1:3001/mcp', {
				method: 'POST',
				headers: {
					host: '127.0.0.1:3001',
					origin: 'https://evil.attacker.example',
					'content-type': 'application/json'
				},
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
			})
		);
		expect(badOriginRes.status).toBe(403);
	});

	it('handles CORS OPTIONS preflight for allowed origins and rejects disallowed origins', async () => {
		const allowedPreflight = await handleMcpHttpRequest(
			new Request('http://127.0.0.1:3001/mcp', {
				method: 'OPTIONS',
				headers: {
					host: '127.0.0.1:3001',
					origin: 'http://localhost:5173',
					'access-control-request-method': 'POST'
				}
			})
		);
		expect(allowedPreflight.status).toBe(204);
		expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe(
			'http://localhost:5173'
		);
		expect(allowedPreflight.headers.get('access-control-allow-methods')).toContain('POST');
		expect(allowedPreflight.headers.get('access-control-allow-headers')).toContain('Authorization');
		expect(allowedPreflight.headers.get('vary')).toContain('Origin');

		const blockedPreflight = await handleMcpHttpRequest(
			new Request('http://127.0.0.1:3001/mcp', {
				method: 'OPTIONS',
				headers: {
					host: '127.0.0.1:3001',
					origin: 'https://evil.attacker.example'
				}
			})
		);
		expect(blockedPreflight.status).toBe(403);
	});

	it('rejects invalid, expired, and revoked Bearer tokens with 401', async () => {
		const demoUserId = await getDemoUserId();
		const expiredToken = await createApiToken({
			userId: demoUserId,
			name: 'HTTP Expired Token',
			scopes: ['read'],
			expiresAt: new Date(Date.now() - 60_000)
		});
		const revokedToken = await createApiToken({
			userId: demoUserId,
			name: 'HTTP Revoked Token',
			scopes: ['read']
		});
		await revokeApiToken(demoUserId, revokedToken.id);

		try {
			for (const rawToken of ['tt_pat_nonexistent_token', expiredToken.token, revokedToken.token]) {
				const res = await handleMcpHttpRequest(
					new Request('http://127.0.0.1:3001/mcp', {
						method: 'POST',
						headers: {
							host: '127.0.0.1:3001',
							'content-type': 'application/json',
							accept: 'application/json, text/event-stream',
							authorization: `Bearer ${rawToken}`
						},
						body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
					})
				);
				expect(res.status).toBe(401);
			}
		} finally {
			await db.delete(apiTokens).where(eq(apiTokens.id, expiredToken.id));
			await db.delete(apiTokens).where(eq(apiTokens.id, revokedToken.id));
		}
	});

	it('filters tools/list per-request by token scopes on Streamable HTTP', async () => {
		const demoUserId = await getDemoUserId();
		const readToken = await createApiToken({
			userId: demoUserId,
			name: 'HTTP Read Token',
			scopes: ['read']
		});
		const fullToken = await createApiToken({
			userId: demoUserId,
			name: 'HTTP Full Token',
			scopes: ['read', 'timer', 'plan']
		});

		try {
			const readRes = await handleMcpHttpRequest(
				new Request('http://127.0.0.1:3001/mcp', {
					method: 'POST',
					headers: {
						host: '127.0.0.1:3001',
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
						authorization: `Bearer ${readToken.token}`
					},
					body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
				})
			);

			expect(readRes.status).toBe(200);
			const readText = await readRes.text();
			expect(readText).toContain('search_items');
			expect(readText).toContain('get_today_agenda');
			expect(readText).toContain('get_active_timers');
			expect(readText).not.toContain('start_timer');
			expect(readText).not.toContain('plan_item');

			const fullRes = await handleMcpHttpRequest(
				new Request('http://127.0.0.1:3001/mcp', {
					method: 'POST',
					headers: {
						host: '127.0.0.1:3001',
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
						authorization: `Bearer ${fullToken.token}`
					},
					body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
				})
			);

			expect(fullRes.status).toBe(200);
			const fullText = await fullRes.text();
			expect(fullText).toContain('search_items');
			expect(fullText).toContain('get_today_agenda');
			expect(fullText).toContain('start_timer');
			expect(fullText).toContain('plan_item');
			expect(fullText).toContain('create_todo');
			expect(fullText).toContain('complete_item');
		} finally {
			await db.delete(apiTokens).where(eq(apiTokens.id, readToken.id));
			await db.delete(apiTokens).where(eq(apiTokens.id, fullToken.id));
		}
	});

	it('enforces per-token rate limiting (429 + Retry-After) and extracts redacted audit metadata', async () => {
		const limiter = new TokenBucketRateLimiter(2);
		expect(limiter.consume('tok-1', 1000).allowed).toBe(true);
		expect(limiter.consume('tok-1', 1000).allowed).toBe(true);
		const blocked = limiter.consume('tok-1', 1000);
		expect(blocked.allowed).toBe(false);
		expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
		// Refills after 30s (+1 token)
		expect(limiter.consume('tok-1', 31_000).allowed).toBe(true);

		const meta = extractRpcAuditMeta(
			JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: {
					name: 'log_sleep',
					arguments: { durationMinutes: 450, notes: 'Secret personal sleep note' }
				}
			})
		);
		expect(meta?.rpcMethod).toBe('tools/call');
		expect(meta?.toolName).toBe('log_sleep');
		expect(meta?.argKeys).toEqual(['durationMinutes', 'notes']);
		expect(meta?.argDigest).toMatch(/^[0-9a-f]{12}$/);

		const dir = mkdtempSync(path.join(tmpdir(), 'timetrack-mcp-audit-'));
		const logPath = path.join(dir, 'audit.jsonl');
		try {
			recordMcpAudit(
				{
					ts: '2026-05-01T10:00:00.000Z',
					tokenId: 'tok-1',
					userId: 'u-1',
					username: 'demo',
					rpcMethod: 'tools/call',
					toolName: 'log_sleep',
					argKeys: meta?.argKeys,
					argDigest: meta?.argDigest,
					status: 200,
					durationMs: 12
				},
				logPath
			);
			const line = readFileSync(logPath, 'utf8').trim();
			expect(line).toContain('"toolName":"log_sleep"');
			expect(line).not.toContain('Secret personal sleep note');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}

		// End-to-end 429 check through handleMcpHttpRequest
		const demoUserId = await getDemoUserId();
		const tok = await createApiToken({
			userId: demoUserId,
			name: 'HTTP Rate Limit Token',
			scopes: ['read']
		});
		const prevRpm = process.env.MCP_RATE_LIMIT_RPM;
		process.env.MCP_RATE_LIMIT_RPM = '1';
		resetMcpRateLimiter();
		try {
			const mkReq = () =>
				new Request('http://127.0.0.1:3001/mcp', {
					method: 'POST',
					headers: {
						host: '127.0.0.1:3001',
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
						authorization: `Bearer ${tok.token}`
					},
					body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
				});
			expect((await handleMcpHttpRequest(mkReq())).status).toBe(200);
			const second = await handleMcpHttpRequest(mkReq());
			expect(second.status).toBe(429);
			expect(second.headers.get('retry-after')).toBeTruthy();
		} finally {
			if (prevRpm === undefined) delete process.env.MCP_RATE_LIMIT_RPM;
			else process.env.MCP_RATE_LIMIT_RPM = prevRpm;
			resetMcpRateLimiter();
			await db.delete(apiTokens).where(eq(apiTokens.id, tok.id));
		}
	});
});
