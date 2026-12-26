import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export interface McpAuditEntry {
	ts: string;
	tokenId: string;
	userId: string;
	username: string;
	rpcMethod: string;
	toolName?: string;
	argKeys?: string[];
	argDigest?: string;
	status: number;
	durationMs: number;
}

export interface ParsedRpcCallMeta {
	rpcMethod: string;
	toolName?: string;
	argKeys?: string[];
	argDigest?: string;
}

/**
 * Extracts non-sensitive JSON-RPC metadata from a `/mcp` request body without logging
 * free-text user fields (like notes or titles) — only argument key names and a short SHA-256 digest.
 */
export function extractRpcAuditMeta(rawBody: string): ParsedRpcCallMeta | null {
	if (!rawBody) return null;
	try {
		const parsed = JSON.parse(rawBody) as {
			method?: unknown;
			params?: { name?: unknown; arguments?: unknown };
		};
		if (typeof parsed?.method !== 'string') return null;

		const meta: ParsedRpcCallMeta = { rpcMethod: parsed.method };
		if (parsed.method === 'tools/call' && parsed.params && typeof parsed.params === 'object') {
			if (typeof parsed.params.name === 'string') {
				meta.toolName = parsed.params.name;
			}
			if (parsed.params.arguments && typeof parsed.params.arguments === 'object') {
				const args = parsed.params.arguments as Record<string, unknown>;
				meta.argKeys = Object.keys(args).sort();
				meta.argDigest = createHash('sha256')
					.update(JSON.stringify(args))
					.digest('hex')
					.slice(0, 12);
			}
		}
		return meta;
	} catch {
		return null;
	}
}

function resolveAuditLogPath(): string | null {
	const raw = process.env.MCP_AUDIT_LOG?.trim();
	if (raw === 'off' || raw === 'false' || raw === '0') return null;
	if (raw) return path.resolve(raw);
	// Avoid creating files during unit tests unless explicitly opted in via MCP_AUDIT_LOG.
	if (process.env.NODE_ENV === 'test' || process.env.BUN_ENV === 'test') return null;
	return path.resolve('.logs/mcp-audit.jsonl');
}

/**
 * Appends a single JSONL audit record for standalone HTTP MCP requests.
 * Strictly fail-safe: disk errors are swallowed so audit logging never disrupts tool calls.
 */
export function recordMcpAudit(entry: McpAuditEntry, explicitPath?: string | null): void {
	const targetPath = explicitPath !== undefined ? explicitPath : resolveAuditLogPath();
	if (!targetPath) return;
	try {
		mkdirSync(path.dirname(targetPath), { recursive: true });
		appendFileSync(targetPath, `${JSON.stringify(entry)}\n`, 'utf8');
	} catch {
		// Never fail a user request if the audit log path is unwritable.
	}
}
