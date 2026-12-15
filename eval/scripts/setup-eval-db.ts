import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const evalDir = path.resolve(import.meta.dir, '..');
const rootDir = path.resolve(evalDir, '..');
const envPath = path.join(evalDir, '.env.eval');

const DEFAULT_DB_URL = 'postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval';

function parseEnvFile(filePath: string): Map<string, string> {
	const map = new Map<string, string>();
	if (!existsSync(filePath)) return map;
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
		map.set(key, val);
	}
	return map;
}

function assertSafeEvalDbUrl(dbUrl: string): void {
	const parsed = new URL(dbUrl);
	const dbName = parsed.pathname.replace(/^\//, '');
	if (!dbName.endsWith('_eval')) {
		throw new Error(
			`Refusing to reset database "${dbName}": EVAL_DATABASE_URL must target a database whose name ends with "_eval".`
		);
	}
}

async function runRootBun(args: string[], dbUrl: string, captureStdout = false): Promise<string> {
	const proc = Bun.spawn(['bun', ...args], {
		cwd: rootDir,
		env: {
			...process.env,
			DATABASE_URL: dbUrl
		},
		stdout: captureStdout ? 'pipe' : 'inherit',
		stderr: 'inherit'
	});

	const stdoutText = captureStdout && proc.stdout ? await new Response(proc.stdout).text() : '';
	const exitCode = await proc.exited;
	if (exitCode !== 0) {
		throw new Error(`Command "bun ${args.join(' ')}" failed with exit code ${exitCode}`);
	}
	return stdoutText;
}

async function main(): Promise<void> {
	const existing = parseEnvFile(envPath);
	const dbUrl =
		process.env.EVAL_DATABASE_URL || existing.get('EVAL_DATABASE_URL') || DEFAULT_DB_URL;
	assertSafeEvalDbUrl(dbUrl);

	console.log(`[eval:db] Resetting isolated database (${dbUrl.replace(/:[^:@]+@/, ':***@')})...`);

	// 1. Wipe and recreate public schema (safe because assertSafeEvalDbUrl enforced *_eval)
	await runRootBun(
		[
			'-e',
			`
			import postgres from 'postgres';
			const sql = postgres(process.env.DATABASE_URL, { max: 1 });
			try {
				await sql.unsafe('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;');
			} finally {
				await sql.end();
			}
			`
		],
		dbUrl
	);

	// 2. Apply Drizzle migrations
	await runRootBun(['run', 'src/lib/server/db/migrate.ts'], dbUrl);

	// 3. Seed @demo workspace
	await runRootBun(['run', 'src/lib/server/db/seed.ts'], dbUrl);

	// 4. Create 3 scoped PATs for @demo using TimeTrack's real api-token.service
	const tokenJson = await runRootBun(
		[
			'-e',
			`
			import { eq } from 'drizzle-orm';
			import { db, getPgClient } from '#lib/server/db/index.js';
			import { users } from '#lib/server/db/schema.js';
			import { createApiToken } from '#lib/server/services/api-token.service.js';
			import { DEMO_USERNAME } from '#lib/server/services/demo-seeder.service.js';

			try {
				const [demo] = await db
					.select({ id: users.id })
					.from(users)
					.where(eq(users.username, DEMO_USERNAME))
					.limit(1);
				if (!demo) throw new Error('Demo user not found after seed');

				const readTok = await createApiToken({ userId: demo.id, name: 'Eval Read', scopes: ['read'] });
				const timerTok = await createApiToken({ userId: demo.id, name: 'Eval Timer', scopes: ['read', 'timer'] });
				const fullTok = await createApiToken({ userId: demo.id, name: 'Eval Full', scopes: ['read', 'timer', 'plan'] });

				console.log(JSON.stringify({
					read: readTok.token,
					timer: timerTok.token,
					full: fullTok.token
				}));
			} finally {
				await getPgClient().end();
			}
			`
		],
		dbUrl,
		true
	);

	const tokens = JSON.parse(tokenJson.trim()) as {
		read: string;
		timer: string;
		full: string;
	};

	const merged = new Map<string, string>([
		['EVAL_DATABASE_URL', dbUrl],
		['EVAL_MCP_URL', existing.get('EVAL_MCP_URL') || 'http://127.0.0.1:3002/mcp'],
		['EVAL_MCP_PORT', existing.get('EVAL_MCP_PORT') || '3002'],
		['LLM_BASE_URL', existing.get('LLM_BASE_URL') || 'http://127.0.0.1:8080/v1'],
		['LLM_MODEL', existing.get('LLM_MODEL') || 'qwen3-8b'],
		['LLM_API_KEY', existing.get('LLM_API_KEY') || 'local-no-key'],
		['EVAL_TOKEN_READ', tokens.read],
		['EVAL_TOKEN_TIMER', tokens.timer],
		['EVAL_TOKEN_FULL', tokens.full]
	]);

	// Preserve any extra custom keys the user added to .env.eval
	for (const [k, v] of existing.entries()) {
		if (!merged.has(k)) merged.set(k, v);
	}

	const lines = [
		'# Auto-generated / updated by `bun run db:reset` (gitignored)',
		...Array.from(merged.entries()).map(([k, v]) => `${k}="${v}"`),
		''
	];
	writeFileSync(envPath, lines.join('\n'), 'utf8');

	console.log('[eval:db] Ready! Fresh @demo seed + 3 scoped tokens written to eval/.env.eval.');
}

main().catch((err) => {
	console.error('[eval:db] Error:', err);
	process.exit(1);
});
