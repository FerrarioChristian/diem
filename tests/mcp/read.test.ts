import { describe, expect, it } from 'bun:test';
import { InMemoryTransport, type JSONRPCMessage } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { users } from '#lib/server/db/schema.js';
import { DEMO_USERNAME } from '#lib/server/services/demo-seeder.service.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { createTimeTrackMcpServer } from '../../mcp/server.js';

async function rpcCall(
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

async function getDemoUser() {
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

describe('TimeTrack MCP read tools', () => {
	it('lists get_today_agenda and returns structuredContent + content for @demo', async () => {
		const demoUser = await getDemoUser();
		const auth: ValidatedApiToken = {
			tokenId: 'test-token-id',
			user: demoUser,
			scopes: ['read']
		};

		const server = createTimeTrackMcpServer(() => auth);
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

		await server.connect(serverTransport);
		await clientTransport.start();

		try {
			const listRes = await rpcCall(clientTransport, 1, 'tools/list');
			const tools = (
				listRes.result as { tools: Array<{ name: string; annotations?: Record<string, unknown> }> }
			).tools;
			const todayTool = tools.find((t) => t.name === 'get_today_agenda');
			expect(todayTool).toBeDefined();
			expect(todayTool?.annotations?.readOnlyHint).toBe(true);

			const callRes = await rpcCall(clientTransport, 2, 'tools/call', {
				name: 'get_today_agenda',
				arguments: { includeCompleted: true }
			});

			const result = callRes.result as {
				isError?: boolean;
				content: Array<{ type: string; text: string }>;
				structuredContent: {
					activeDateStr: string;
					budget: { wakingRemainingMinutes: number };
					scheduled: unknown[];
					flexible: unknown[];
				};
			};

			expect(result.isError).toBeUndefined();
			expect(result.content[0]?.type).toBe('text');
			expect(result.content[0]?.text).toContain('Today (');
			expect(result.structuredContent.activeDateStr).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(typeof result.structuredContent.budget.wakingRemainingMinutes).toBe('number');
			expect(Array.isArray(result.structuredContent.scheduled)).toBe(true);
			expect(Array.isArray(result.structuredContent.flexible)).toBe(true);
			const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
			for (const item of [
				...(result.structuredContent.scheduled as Array<{ id: string }>),
				...(result.structuredContent.flexible as Array<{ id: string }>)
			]) {
				expect(item.id).toMatch(uuidRe);
			}

			const activitiesRes = await rpcCall(clientTransport, 3, 'tools/call', {
				name: 'get_activities',
				arguments: {}
			});
			const activitiesPayload = activitiesRes.result as {
				isError?: boolean;
				structuredContent: { activities: Array<{ id: string; name: string }> };
			};
			expect(activitiesPayload.isError).toBeUndefined();
			expect(Array.isArray(activitiesPayload.structuredContent.activities)).toBe(true);

			const tomorrowRes = await rpcCall(clientTransport, 4, 'tools/call', {
				name: 'get_tomorrow_plan',
				arguments: {}
			});
			const tomorrowPayload = tomorrowRes.result as {
				isError?: boolean;
				structuredContent: {
					tomorrowStr: string;
					budget: { wakingCapacityMinutes: number };
					scheduledItems: Array<{ id: string }>;
					flexibleItems: Array<{ id: string }>;
				};
			};
			expect(tomorrowPayload.isError).toBeUndefined();
			expect(tomorrowPayload.structuredContent.tomorrowStr).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(typeof tomorrowPayload.structuredContent.budget.wakingCapacityMinutes).toBe('number');
			for (const item of [
				...tomorrowPayload.structuredContent.scheduledItems,
				...tomorrowPayload.structuredContent.flexibleItems
			]) {
				expect(item.id).toMatch(uuidRe);
			}

			const backlogRes = await rpcCall(clientTransport, 5, 'tools/call', {
				name: 'get_backlog',
				arguments: {}
			});
			const backlogPayload = backlogRes.result as {
				isError?: boolean;
				structuredContent: {
					unfinishedToday: unknown[];
					backlogTodos: unknown[];
				};
			};
			expect(backlogPayload.isError).toBeUndefined();
			expect(Array.isArray(backlogPayload.structuredContent.unfinishedToday)).toBe(true);
			expect(Array.isArray(backlogPayload.structuredContent.backlogTodos)).toBe(true);

			// Fuzzy search across @demo entities using first activity name (with deliberate slight typo/case)
			const firstAct = activitiesPayload.structuredContent.activities[0];
			if (firstAct) {
				const partialQuery = firstAct.name
					.slice(0, Math.max(3, firstAct.name.length - 1))
					.toLowerCase();
				const searchRes = await rpcCall(clientTransport, 6, 'tools/call', {
					name: 'search_items',
					arguments: { query: partialQuery }
				});
				const searchPayload = searchRes.result as {
					isError?: boolean;
					structuredContent: {
						matches: Array<{ kind: string; id: string; title: string; score: number }>;
					};
				};
				expect(searchPayload.isError).toBeUndefined();
				expect(searchPayload.structuredContent.matches.some((m) => m.id === firstAct.id)).toBe(
					true
				);
			}

			const activeTimersRes = await rpcCall(clientTransport, 7, 'tools/call', {
				name: 'get_active_timers',
				arguments: {}
			});
			const activeTimersPayload = activeTimersRes.result as {
				isError?: boolean;
				structuredContent: { activeSessions: unknown[]; activeRoutineTimers: unknown[] };
			};
			expect(activeTimersPayload.isError).toBeUndefined();
			expect(Array.isArray(activeTimersPayload.structuredContent.activeSessions)).toBe(true);
			expect(Array.isArray(activeTimersPayload.structuredContent.activeRoutineTimers)).toBe(true);
		} finally {
			await clientTransport.close();
			await server.close();
		}
	});

	it('hides read tools from tools/list and rejects calls when token lacks read scope', async () => {
		const demoUser = await getDemoUser();
		const auth: ValidatedApiToken = {
			tokenId: 'test-token-id',
			user: demoUser,
			scopes: ['plan']
		};

		const server = createTimeTrackMcpServer(() => auth);
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

		await server.connect(serverTransport);
		await clientTransport.start();

		try {
			const listRes = await rpcCall(clientTransport, 1, 'tools/list');
			const tools = (listRes.result as { tools: Array<{ name: string }> }).tools;
			expect(tools.some((t) => t.name === 'get_today_agenda')).toBe(false);
			expect(tools.some((t) => t.name === 'plan_item')).toBe(true);

			const callRes = await rpcCall(clientTransport, 2, 'tools/call', {
				name: 'get_today_agenda',
				arguments: {}
			});

			expect(callRes.error).toBeDefined();
		} finally {
			await clientTransport.close();
			await server.close();
		}
	});
});
