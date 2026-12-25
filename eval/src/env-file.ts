import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export const DEFAULT_EVAL_DB_URL =
	'postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval';

export function resolveEvalDbUrl(evalDir: string): string {
	const fileVars = parseEnvFile(path.join(evalDir, '.env.eval'));
	return process.env.EVAL_DATABASE_URL || fileVars.EVAL_DATABASE_URL || DEFAULT_EVAL_DB_URL;
}

/**
 * Parses `.env`-style text supporting optional `export ` prefixes, quoted values,
 * and unquoted inline `#` comments.
 */
export function parseEnvContent(content: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const rawLine of content.split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const line = trimmed.startsWith('export ') ? trimmed.slice('export '.length).trim() : trimmed;
		const eqIdx = line.indexOf('=');
		if (eqIdx === -1) continue;
		const key = line.slice(0, eqIdx).trim();
		if (!key) continue;
		let val = line.slice(eqIdx + 1).trim();

		if (
			(val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
			(val.startsWith("'") && val.endsWith("'") && val.length >= 2)
		) {
			val = val.slice(1, -1);
		} else {
			const commentIdx = val.search(/\s+#/);
			if (commentIdx !== -1) {
				val = val.slice(0, commentIdx).trim();
			}
		}
		out[key] = val;
	}
	return out;
}

export function parseEnvFile(filePath: string): Record<string, string> {
	if (!existsSync(filePath)) return {};
	return parseEnvContent(readFileSync(filePath, 'utf8'));
}

/**
 * Safety guard preventing eval scripts from ever targeting a non-eval or remote database.
 * Requires the database name to end with `_eval` and the host to be loopback
 * (unless `EVAL_ALLOW_REMOTE_DB=1` is explicitly set).
 */
export function assertSafeEvalDbUrl(dbUrl: string, options?: { allowRemote?: boolean }): void {
	let parsed: URL;
	try {
		parsed = new URL(dbUrl);
	} catch (err) {
		throw new Error(`Invalid EVAL_DATABASE_URL: ${dbUrl}`, { cause: err });
	}

	const dbName = parsed.pathname.replace(/^\//, '');
	if (!dbName.endsWith('_eval')) {
		throw new Error(
			`Refusing to use database "${dbName}": EVAL_DATABASE_URL must target a database whose name ends with "_eval".`
		);
	}

	const allowRemote =
		options?.allowRemote ??
		(process.env.EVAL_ALLOW_REMOTE_DB === '1' || process.env.EVAL_ALLOW_REMOTE_DB === 'true');
	const hostname = parsed.hostname.toLowerCase();
	if (!allowRemote && !LOOPBACK_HOSTS.has(hostname)) {
		throw new Error(
			`Refusing to connect eval harness to non-loopback host "${parsed.hostname}". ` +
				`Use localhost/127.0.0.1 or set EVAL_ALLOW_REMOTE_DB=1 explicitly.`
		);
	}
}

/**
 * Timezone-safe local calendar date (`YYYY-MM-DD`) without relying on `toISOString()`.
 */
export function todayLocalIso(now = new Date()): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(now);
	const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
	const m = parts.find((p) => p.type === 'month')?.value ?? '01';
	const d = parts.find((p) => p.type === 'day')?.value ?? '01';
	return `${y}-${m}-${d}`;
}
