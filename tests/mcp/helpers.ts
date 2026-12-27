import { InMemoryTransport, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { users } from '#lib/server/db/schema.js';
import type { ApiTokenScope, ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { DEMO_USERNAME } from '#lib/server/services/demo-seeder.service.js';
import { createTimeTrackMcpServer } from '../../mcp/server.js';

export async function rpcCall(
	clientTransport: InMemoryTransport,
	id: number,
	method: string,
	params?: Record<string, unknown>
): Promise<Record<string, unknown>> {
	return new Promise((resolve, reject) => {
		const prevOnMessage = clientTransport.onmessage;
		clientTransport.onmessage = (msg: JSONRPCMessage) => {
			if ('id' in msg && msg.id === id) {
				clientTransport.onmessage = prevOnMessage;
				resolve(msg as unknown as Record<string, unknown>);
			}
		};
		clientTransport.onerror = (err) => reject(err);
		clientTransport
			.send({
				jsonrpc: '2.0',
				id,
				method,
				...(params ? { params } : {})
			} as JSONRPCMessage)
			.catch(reject);
	});
}

export async function getDemoUser() {
	const [demo] = await db
		.select({
			id: users.id,
			username: users.username,
			timezone: users.timezone,
			wakeTime: users.wakeTime,
			bedTime: users.bedTime,
			sleepTargetMinutes: users.sleepTargetMinutes
		})
		.from(users)
		.where(eq(users.username, DEMO_USERNAME))
		.limit(1);
	if (!demo) {
		throw new Error(`@${DEMO_USERNAME} user is required for MCP tests`);
	}
	return demo;
}

export async function withMcpTestClient<T>(
	scopes: ApiTokenScope[],
	fn: (ctx: {
		clientTransport: InMemoryTransport;
		demoUser: Awaited<ReturnType<typeof getDemoUser>>;
	}) => Promise<T>
): Promise<T> {
	const demoUser = await getDemoUser();
	const auth: ValidatedApiToken = {
		tokenId: `test-${scopes.join('-')}-token`,
		user: demoUser,
		scopes
	};

	const server = createTimeTrackMcpServer(() => auth, auth.scopes);
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	await clientTransport.start();

	try {
		return await fn({ clientTransport, demoUser });
	} finally {
		await clientTransport.close();
		await server.close();
	}
}
