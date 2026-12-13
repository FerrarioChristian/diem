import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { resolveMcpAuthFromEnv } from './auth.js';
import { registerReadTools } from './tools/read.js';
import { registerTimerTools } from './tools/timer.js';
import { registerPlanningTools } from './tools/planning.js';
import { registerResources } from './resources.js';
import { registerPrompts } from './prompts.js';

export function createTimeTrackMcpServer(
	getAuth: () => ValidatedApiToken,
	scopes?: readonly string[]
): McpServer {
	const server = new McpServer({
		name: 'timetrack',
		version: '0.1.0'
	});

	const resolvedScopes = scopes ?? getAuth().scopes;

	if (resolvedScopes.includes('read')) {
		registerReadTools(server, getAuth);
		registerResources(server, getAuth);
		registerPrompts(server, getAuth);
	}
	if (resolvedScopes.includes('timer')) {
		registerTimerTools(server, getAuth);
	}
	if (resolvedScopes.includes('plan')) {
		registerPlanningTools(server, getAuth);
	}

	return server;
}

async function main(): Promise<void> {
	const auth = await resolveMcpAuthFromEnv();
	const server = createTimeTrackMcpServer(() => auth);
	const transport = new StdioServerTransport();

	await server.connect(transport);
	console.error(
		`[timetrack-mcp] Ready on stdio for @${auth.user.username} (scopes: ${auth.scopes.join(', ')})`
	);
}

if (import.meta.main) {
	main().catch((err) => {
		console.error('[timetrack-mcp] Fatal startup error:', err);
		process.exit(1);
	});
}
