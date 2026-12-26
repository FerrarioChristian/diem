import path from 'node:path';
import { assertSafeEvalDbUrl, resolveEvalDbUrl } from './env-file.js';

const DATA_TABLES_TO_TRUNCATE = [
	'categories',
	'tags',
	'activities',
	'activity_todos',
	'activity_todo_checklist_items',
	'activity_sessions',
	'goals',
	'routine_groups',
	'routines',
	'routine_group_memberships',
	'activity_tags',
	'routine_tags',
	'routine_checklist_items',
	'routine_completions',
	'daily_plan_items',
	'active_timers',
	'sleep_logs'
] as const;

/**
 * Resets all @demo workspace productivity data inside the isolated `*_eval` database
 * and re-seeds a fresh @demo dataset while preserving table OIDs, `users`, and `api_tokens`.
 *
 * Keeping schema & `api_tokens` intact allows the already-running eval MCP HTTP server
 * to keep serving the same `EVAL_TOKEN_*` values with zero restart and zero prepared-statement issues.
 */
export async function resetEvalWorkspaceData(evalDir: string): Promise<void> {
	const rootDir = path.resolve(evalDir, '..');
	const dbUrl = resolveEvalDbUrl(evalDir);
	assertSafeEvalDbUrl(dbUrl);

	const truncateSql = `TRUNCATE TABLE ${DATA_TABLES_TO_TRUNCATE.join(', ')} CASCADE;`;
	const script = `
		import { getPgClient } from '#lib/server/db/index.js';
		import { ensureDemoUserSeeded } from '#lib/server/services/demo-seeder.service.js';

		const sql = getPgClient();
		try {
			await sql.unsafe(${JSON.stringify(truncateSql)});
			await ensureDemoUserSeeded();
		} finally {
			await sql.end();
		}
	`;

	const proc = Bun.spawn(['bun', '-e', script], {
		cwd: rootDir,
		env: {
			...process.env,
			DATABASE_URL: dbUrl
		},
		stdout: 'pipe',
		stderr: 'pipe'
	});

	const [stderrText, exitCode] = await Promise.all([
		proc.stderr ? new Response(proc.stderr).text() : Promise.resolve(''),
		proc.exited
	]);

	if (exitCode !== 0) {
		throw new Error(
			`Failed to reset isolated eval workspace (exit ${exitCode}): ${stderrText.trim() || 'unknown error'}`
		);
	}
}
