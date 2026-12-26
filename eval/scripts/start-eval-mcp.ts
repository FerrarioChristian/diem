import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { assertSafeEvalDbUrl, parseEnvFile, resolveEvalDbUrl } from '../src/env-file.js';

const evalDir = path.resolve(import.meta.dir, '..');
const rootDir = path.resolve(evalDir, '..');
const envPath = path.join(evalDir, '.env.eval');

const envVars = parseEnvFile(envPath);
const dbUrl = resolveEvalDbUrl(evalDir);
assertSafeEvalDbUrl(dbUrl);
const port = process.env.EVAL_MCP_PORT || envVars.EVAL_MCP_PORT || '3002';

// Vite dev replaces src/lib/paraglide/messages.js with a virtual:paraglide shim that fails in standalone Bun.
const paraglideEntry = path.join(rootDir, 'src/lib/paraglide/messages.js');
if (
	!existsSync(paraglideEntry) ||
	readFileSync(paraglideEntry, 'utf8').includes('virtual:paraglide')
) {
	console.log('[eval:mcp] Compiling standalone Paraglide messages...');
	const compileProc = Bun.spawn(['bun', 'run', 'i18n:compile'], {
		cwd: rootDir,
		stdout: 'inherit',
		stderr: 'inherit'
	});
	const compileCode = await compileProc.exited;
	if (compileCode !== 0) {
		process.exit(compileCode);
	}
}

console.log(
	`[eval:mcp] Starting isolated TimeTrack MCP HTTP server on http://127.0.0.1:${port}/mcp`
);

const proc = Bun.spawn(['bun', 'mcp/http.ts'], {
	cwd: rootDir,
	env: {
		...process.env,
		DATABASE_URL: dbUrl,
		MCP_HOST: '127.0.0.1',
		MCP_PORT: port,
		MCP_RATE_LIMIT_RPM: process.env.MCP_RATE_LIMIT_RPM ?? '0',
		MCP_AUDIT_LOG: process.env.MCP_AUDIT_LOG ?? 'off'
	},
	stdout: 'inherit',
	stderr: 'inherit'
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		proc.kill(signal);
	});
}

const exitCode = await proc.exited;
process.exit(exitCode);
