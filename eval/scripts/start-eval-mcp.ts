import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const evalDir = path.resolve(import.meta.dir, '..');
const rootDir = path.resolve(evalDir, '..');
const envPath = path.join(evalDir, '.env.eval');

function loadEnvFile(filePath: string): Record<string, string> {
	const out: Record<string, string> = {};
	if (!existsSync(filePath)) return out;
	for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const eqIdx = line.indexOf('=');
		if (eqIdx === -1) continue;
		const key = line.slice(0, eqIdx).trim();
		let val = line.slice(eqIdx + 1).trim();
		if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
			val = val.slice(1, -1);
		}
		out[key] = val;
	}
	return out;
}

const envVars = loadEnvFile(envPath);
const dbUrl =
	process.env.EVAL_DATABASE_URL ||
	envVars.EVAL_DATABASE_URL ||
	'postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval';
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
		MCP_PORT: port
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
