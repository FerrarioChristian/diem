import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import type { ToolSet } from 'ai';
import type { DemoWorldSnapshot, ToolCallTrace } from './cases.js';

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export async function loadToolsWithWriteSet(client: MCPClient): Promise<{
	tools: ToolSet;
	writeTools: Set<string>;
}> {
	const toolDefs = await client.listTools();
	const tools = client.toolsFromDefinitions(toolDefs) as ToolSet;
	const writeTools = new Set(
		toolDefs.tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name)
	);
	return { tools, writeTools };
}

export async function connectEvalMcp(mcpUrl: string, token: string): Promise<MCPClient> {
	return createMCPClient({
		transport: {
			type: 'http',
			url: mcpUrl,
			headers: {
				Authorization: `Bearer ${token}`
			}
		}
	});
}

export async function assertMcpHealthy(mcpUrl: string): Promise<void> {
	const healthUrl = new URL('/health', mcpUrl).toString();
	try {
		const res = await fetch(healthUrl, { signal: AbortSignal.timeout(3000) });
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		}
	} catch (err) {
		throw new Error(
			`Eval MCP server is not reachable at ${healthUrl} (${err instanceof Error ? err.message : String(err)}).\n` +
				`Start it in another terminal with: cd eval && bun run mcp:start`,
			{ cause: err }
		);
	}
}

interface ParsedToolOutput {
	outputText: string;
	structuredOutput?: Record<string, unknown>;
	isError: boolean;
}

export function parseMcpToolOutput(raw: unknown): ParsedToolOutput {
	if (!raw || typeof raw !== 'object') {
		return { outputText: String(raw ?? ''), isError: false };
	}
	const rec = raw as Record<string, unknown>;
	const isError = rec.isError === true;
	const structuredOutput =
		rec.structuredContent && typeof rec.structuredContent === 'object'
			? (rec.structuredContent as Record<string, unknown>)
			: undefined;

	const outputText = Array.isArray(rec.content)
		? rec.content
				.map((part) => {
					if (part && typeof part === 'object' && 'text' in part) {
						return String((part as { text?: unknown }).text ?? '');
					}
					return JSON.stringify(part);
				})
				.join('\n')
		: JSON.stringify(raw);

	return { outputText, structuredOutput, isError };
}

function addDaysIso(isoDate: string, deltaDays: number): string {
	const [y, m, d] = isoDate.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
	return dt.toISOString().slice(0, 10);
}

export async function fetchDemoWorldSnapshot(
	mcpUrl: string,
	fullToken: string
): Promise<DemoWorldSnapshot> {
	const client = await connectEvalMcp(mcpUrl, fullToken);
	try {
		const tools = await client.tools();

		const agendaRes = parseMcpToolOutput(await tools.get_today_agenda.execute({}));
		const activitiesRes = parseMcpToolOutput(await tools.get_activities.execute({}));
		const backlogRes = parseMcpToolOutput(await tools.get_backlog.execute({}));
		const tomorrowRes = parseMcpToolOutput(await tools.get_tomorrow_plan.execute({}));

		const activeDateStr = String(
			agendaRes.structuredOutput?.activeDateStr ?? new Date().toISOString().slice(0, 10)
		);

		const activitiesByName: Record<string, string> = {};
		const rawActivities = activitiesRes.structuredOutput?.activities;
		if (Array.isArray(rawActivities)) {
			for (const act of rawActivities) {
				if (act && typeof act === 'object' && 'name' in act && 'id' in act) {
					activitiesByName[String(act.name)] = String(act.id);
				}
			}
		}

		const todosByTitle: Record<string, string> = {};
		const routinesByName: Record<string, string> = {};
		const planItemsByTitle: Record<string, string> = {};

		const registerAgendaOrPlanItems = (
			items: unknown,
			idField: 'id' | 'entityId' = 'id',
			defaultBucket: 'todo' | 'plan' = 'todo'
		): void => {
			if (!Array.isArray(items)) return;
			for (const item of items) {
				if (!item || typeof item !== 'object') continue;
				const rec = item as Record<string, unknown>;
				const rawId = rec[idField] ?? rec.id;
				if (typeof rec.title !== 'string' || typeof rawId !== 'string') continue;
				const cleanId = rawId.replace(/^(?:todo|plan|routine):/i, '');
				if (rec.kind === 'ROUTINE') {
					routinesByName[rec.title] = cleanId;
				} else if (
					rec.kind === 'PLAN' ||
					rec.kind === 'PLAN_ITEM' ||
					(!('kind' in rec) && defaultBucket === 'plan')
				) {
					planItemsByTitle[rec.title] = cleanId;
				} else if (!('kind' in rec) || rec.kind === 'TODO') {
					todosByTitle[rec.title] = cleanId;
				}
			}
		};

		registerAgendaOrPlanItems(backlogRes.structuredOutput?.backlogTodos, 'id', 'todo');
		registerAgendaOrPlanItems(backlogRes.structuredOutput?.unfinishedToday, 'entityId', 'todo');
		registerAgendaOrPlanItems(tomorrowRes.structuredOutput?.scheduledItems, 'id', 'plan');
		registerAgendaOrPlanItems(tomorrowRes.structuredOutput?.flexibleItems, 'id', 'plan');
		registerAgendaOrPlanItems(agendaRes.structuredOutput?.scheduled, 'id', 'todo');
		registerAgendaOrPlanItems(agendaRes.structuredOutput?.flexible, 'id', 'todo');

		return {
			activeDateStr,
			tomorrowDateStr: addDaysIso(activeDateStr, 1),
			dayAfterTomorrowDateStr: addDaysIso(activeDateStr, 2),
			activitiesByName,
			todosByTitle,
			routinesByName,
			planItemsByTitle
		};
	} finally {
		await client.close();
	}
}

export async function cleanupActiveTimers(mcpUrl: string, fullToken: string): Promise<void> {
	const client = await connectEvalMcp(mcpUrl, fullToken);
	try {
		const tools = await client.tools();
		const agenda = parseMcpToolOutput(await tools.get_today_agenda.execute({}));

		const activeSessions = agenda.structuredOutput?.activeSessions;
		if (Array.isArray(activeSessions)) {
			for (const s of activeSessions) {
				if (!s || typeof s !== 'object') continue;
				const rec = s as Record<string, unknown>;
				if (typeof rec.activityId === 'string') {
					await tools.stop_timer.execute({ kind: 'ACTIVITY', targetId: rec.activityId });
				} else if (typeof rec.planItemId === 'string') {
					await tools.stop_timer.execute({ kind: 'PLAN_ITEM', targetId: rec.planItemId });
				}
			}
		}

		const activeRoutines = agenda.structuredOutput?.activeRoutineTimers;
		if (Array.isArray(activeRoutines)) {
			for (const r of activeRoutines) {
				if (!r || typeof r !== 'object') continue;
				const rec = r as Record<string, unknown>;
				if (typeof rec.routineId === 'string') {
					await tools.stop_timer.execute({
						kind: 'ROUTINE',
						targetId: rec.routineId,
						routineAction: 'discard'
					});
				}
			}
		}
	} finally {
		await client.close();
	}
}

export async function executeDirectMcpTool(
	mcpUrl: string,
	fullToken: string,
	toolName: string,
	input: Record<string, unknown>
): Promise<void> {
	const client = await connectEvalMcp(mcpUrl, fullToken);
	try {
		const tools = await client.tools();
		const target = tools[toolName];
		if (!target) {
			throw new Error(`Setup tool "${toolName}" not exposed by MCP server`);
		}
		const res = parseMcpToolOutput(await target.execute(input));
		if (res.isError) {
			throw new Error(`Setup tool "${toolName}" returned error: ${res.outputText}`);
		}
	} finally {
		await client.close();
	}
}

export function filterToolSet(tools: ToolSet, allowedTools?: string[]): ToolSet {
	if (!allowedTools || allowedTools.length === 0) return tools;
	const allowed = new Set(allowedTools);
	const filtered: ToolSet = {};
	for (const [name, def] of Object.entries(tools)) {
		if (allowed.has(name)) {
			filtered[name] = def;
		}
	}
	return filtered;
}

export function extractUuids(value: unknown): string[] {
	const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
	const matches = text.match(UUID_REGEX) ?? [];
	return [...new Set(matches.map((m) => m.toLowerCase()))];
}

export function detectHallucinatedUuids(
	toolCalls: ToolCallTrace[],
	writeTools: ReadonlySet<string>
): string[] {
	const seenFromReads = new Set<string>();
	const hallucinated = new Set<string>();

	for (const tc of toolCalls) {
		if (writeTools.has(tc.toolName)) {
			for (const uuid of extractUuids(tc.input)) {
				if (!seenFromReads.has(uuid)) {
					hallucinated.add(uuid);
				}
			}
		}
		for (const uuid of extractUuids(tc.outputText)) {
			seenFromReads.add(uuid);
		}
		if (tc.structuredOutput) {
			for (const uuid of extractUuids(tc.structuredOutput)) {
				seenFromReads.add(uuid);
			}
		}
	}

	return [...hallucinated];
}
