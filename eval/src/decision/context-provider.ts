import {
	cleanupActiveTimers,
	connectEvalMcp,
	executeDirectMcpTool,
	parseMcpToolOutput
} from '../mcp-helpers.js';

export interface DecisionCategoryItem {
	id: string;
	name: string;
	sampleActivities: string[];
}

export interface DecisionActivityItem {
	id: string;
	name: string;
	categoryName?: string;
	focusLevel: 'LOW' | 'MEDIUM' | 'HIGH';
	description?: string;
	openTodosCount?: number;
}

export interface DecisionRoutineItem {
	id: string;
	title: string;
	time?: string;
	focusLevel: 'LOW' | 'MEDIUM' | 'HIGH';
	estimatedMinutes?: number;
}

export interface DecisionPlanItem {
	id: string;
	title: string;
	time?: string;
	focusLevel: 'LOW' | 'MEDIUM' | 'HIGH';
	estimatedMinutes?: number;
}

export interface DecisionActiveTimer {
	kind: 'ACTIVITY' | 'PLAN_ITEM' | 'ROUTINE';
	targetId: string;
	label: string;
}

export interface DecisionWorldContext {
	source: 'mcp-live' | 'offline-fixture';
	activeDateStr: string;
	categories: DecisionCategoryItem[];
	activities: DecisionActivityItem[];
	routines: DecisionRoutineItem[];
	todayPlanItems: DecisionPlanItem[];
	activeTimers: DecisionActiveTimer[];
}

/**
 * Offline fixture mirroring the exact @demo workspace seeded by demo-seeder.service.ts.
 * Used automatically when the eval MCP server is not running or when --offline is passed.
 */
export function buildOfflineDemoContext(): DecisionWorldContext {
	const todayStr = new Date().toISOString().slice(0, 10);
	return {
		source: 'offline-fixture',
		activeDateStr: todayStr,
		categories: [
			{
				id: 'cat-coding',
				name: 'Coding',
				sampleActivities: ['TimeTrack App', 'Home-Lab & DevOps']
			},
			{
				id: 'cat-study',
				name: 'Study & Reading',
				sampleActivities: ['Systems & Reading List']
			},
			{
				id: 'cat-health',
				name: 'Health & Fitness',
				sampleActivities: ['Workout & Mobility']
			},
			{
				id: 'cat-house',
				name: 'House & Life',
				sampleActivities: ['Cooking & Chores']
			},
			{
				id: 'cat-leisure',
				name: 'Leisure & Media',
				sampleActivities: ['Podcasts & YouTube']
			}
		],
		activities: [
			{
				id: 'act-timetrack',
				name: 'TimeTrack App',
				categoryName: 'Coding',
				focusLevel: 'HIGH',
				description: 'SvelteKit 5, Drizzle ORM, and Personal Daily OS features',
				openTodosCount: 3
			},
			{
				id: 'act-homelab',
				name: 'Home-Lab & DevOps',
				categoryName: 'Coding',
				focusLevel: 'HIGH',
				description: 'Docker multi-stage builds, PostgreSQL tuning, and backups',
				openTodosCount: 2
			},
			{
				id: 'act-reading',
				name: 'Systems & Reading List',
				categoryName: 'Study & Reading',
				focusLevel: 'HIGH',
				description: 'Engineering books, distributed systems papers, and reading queue',
				openTodosCount: 2
			},
			{
				id: 'act-workout',
				name: 'Workout & Mobility',
				categoryName: 'Health & Fitness',
				focusLevel: 'MEDIUM',
				description: 'Strength training, cardio, and post-session stretching',
				openTodosCount: 1
			},
			{
				id: 'act-cooking',
				name: 'Cooking & Chores',
				categoryName: 'House & Life',
				focusLevel: 'LOW',
				description: 'Meals, kitchen reset, and recurring home upkeep',
				openTodosCount: 1
			},
			{
				id: 'act-podcasts',
				name: 'Podcasts & YouTube',
				categoryName: 'Leisure & Media',
				focusLevel: 'LOW',
				description: 'Tech & economics podcasts, educational videos during chores',
				openTodosCount: 0
			}
		],
		routines: [
			{
				id: 'rtn-emails',
				title: 'Process Daily Emails',
				time: '09:00',
				focusLevel: 'MEDIUM',
				estimatedMinutes: 20
			},
			{
				id: 'rtn-dinner',
				title: 'Cook & Eat Dinner',
				time: '19:30',
				focusLevel: 'LOW',
				estimatedMinutes: 45
			}
		],
		todayPlanItems: [
			{
				id: 'pln-sync',
				title: 'Weekly architecture sync',
				time: '11:30',
				focusLevel: 'HIGH',
				estimatedMinutes: 45
			}
		],
		activeTimers: []
	};
}

async function isMcpReachable(mcpUrl: string): Promise<boolean> {
	try {
		const healthUrl = new URL('/health', mcpUrl).toString();
		const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
		return res.ok;
	} catch {
		return false;
	}
}

function asFocusLevel(val: unknown): 'LOW' | 'MEDIUM' | 'HIGH' {
	if (val === 'LOW' || val === 'MEDIUM' || val === 'HIGH') return val;
	return 'MEDIUM';
}

function slugifyCategory(name: string): string {
	return `cat-${name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')}`;
}

export async function loadDecisionWorldContext(params: {
	mcpUrl: string;
	fullToken: string;
	forceOffline: boolean;
}): Promise<DecisionWorldContext> {
	const { mcpUrl, fullToken, forceOffline } = params;
	if (forceOffline || !fullToken || !(await isMcpReachable(mcpUrl))) {
		return buildOfflineDemoContext();
	}

	const client = await connectEvalMcp(mcpUrl, fullToken);
	try {
		const tools = await client.tools();
		const [rawActivitiesRes, rawAgendaRes] = await Promise.all([
			tools.get_activities.execute({}),
			tools.get_today_agenda.execute({})
		]);
		const activitiesRes = parseMcpToolOutput(rawActivitiesRes);
		const agendaRes = parseMcpToolOutput(rawAgendaRes);

		const activeDateStr = String(
			agendaRes.structuredOutput?.activeDateStr ?? new Date().toISOString().slice(0, 10)
		);

		const activities: DecisionActivityItem[] = [];
		const categoriesMap = new Map<string, DecisionCategoryItem>();

		const rawActivities = activitiesRes.structuredOutput?.activities;
		if (Array.isArray(rawActivities)) {
			for (const item of rawActivities) {
				if (!item || typeof item !== 'object') continue;
				const rec = item as Record<string, unknown>;
				if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
				const categoryName = typeof rec.categoryName === 'string' ? rec.categoryName : undefined;
				activities.push({
					id: rec.id,
					name: rec.name,
					categoryName,
					focusLevel: asFocusLevel(rec.focusLevel),
					description: typeof rec.description === 'string' ? rec.description : undefined,
					openTodosCount: typeof rec.openTodosCount === 'number' ? rec.openTodosCount : undefined
				});

				if (categoryName) {
					const existing = categoriesMap.get(categoryName);
					if (existing) {
						existing.sampleActivities.push(rec.name);
					} else {
						categoriesMap.set(categoryName, {
							id: slugifyCategory(categoryName),
							name: categoryName,
							sampleActivities: [rec.name]
						});
					}
				}
			}
		}

		const routines: DecisionRoutineItem[] = [];
		const todayPlanItems: DecisionPlanItem[] = [];
		const seenRoutineIds = new Set<string>();
		const seenPlanIds = new Set<string>();

		const collectAgendaItems = (list: unknown): void => {
			if (!Array.isArray(list)) return;
			for (const item of list) {
				if (!item || typeof item !== 'object') continue;
				const rec = item as Record<string, unknown>;
				if (typeof rec.id !== 'string' || typeof rec.title !== 'string') continue;
				const cleanId = rec.id.replace(/^(?:routine|plan|todo):/i, '');
				if (rec.kind === 'ROUTINE' && !seenRoutineIds.has(cleanId)) {
					seenRoutineIds.add(cleanId);
					routines.push({
						id: cleanId,
						title: rec.title,
						time: typeof rec.time === 'string' ? rec.time : undefined,
						focusLevel: asFocusLevel(rec.focusLevel),
						estimatedMinutes:
							typeof rec.estimatedMinutes === 'number' ? rec.estimatedMinutes : undefined
					});
				} else if ((rec.kind === 'PLAN' || rec.kind === 'PLAN_ITEM') && !seenPlanIds.has(cleanId)) {
					seenPlanIds.add(cleanId);
					todayPlanItems.push({
						id: cleanId,
						title: rec.title,
						time: typeof rec.time === 'string' ? rec.time : undefined,
						focusLevel: asFocusLevel(rec.focusLevel),
						estimatedMinutes:
							typeof rec.estimatedMinutes === 'number' ? rec.estimatedMinutes : undefined
					});
				}
			}
		};

		collectAgendaItems(agendaRes.structuredOutput?.scheduled);
		collectAgendaItems(agendaRes.structuredOutput?.flexible);

		const activeTimers: DecisionActiveTimer[] = [];
		const activeSessions = agendaRes.structuredOutput?.activeSessions;
		if (Array.isArray(activeSessions)) {
			for (const s of activeSessions) {
				if (!s || typeof s !== 'object') continue;
				const rec = s as Record<string, unknown>;
				if (typeof rec.planItemId === 'string') {
					activeTimers.push({
						kind: 'PLAN_ITEM',
						targetId: rec.planItemId,
						label: String(rec.activityName ?? 'Active Plan Item')
					});
				} else if (typeof rec.activityId === 'string') {
					activeTimers.push({
						kind: 'ACTIVITY',
						targetId: rec.activityId,
						label: String(rec.activityName ?? 'Active Activity')
					});
				}
			}
		}

		const activeRoutines = agendaRes.structuredOutput?.activeRoutineTimers;
		if (Array.isArray(activeRoutines)) {
			for (const r of activeRoutines) {
				if (!r || typeof r !== 'object') continue;
				const rec = r as Record<string, unknown>;
				if (typeof rec.routineId === 'string') {
					activeTimers.push({
						kind: 'ROUTINE',
						targetId: rec.routineId,
						label: String(rec.routineName ?? 'Active Routine')
					});
				}
			}
		}

		return {
			source: 'mcp-live',
			activeDateStr,
			categories: [...categoriesMap.values()],
			activities,
			routines,
			todayPlanItems,
			activeTimers
		};
	} finally {
		await client.close();
	}
}

export async function executeLiveMcpAction(params: {
	mcpUrl: string;
	fullToken: string;
	toolName: string;
	input: Record<string, unknown>;
}): Promise<{ isError: boolean; outputText: string }> {
	const client = await connectEvalMcp(params.mcpUrl, params.fullToken);
	try {
		const tools = await client.tools();
		const target = tools[params.toolName];
		if (!target) {
			return { isError: true, outputText: `Tool "${params.toolName}" not exposed by MCP server` };
		}
		const res = parseMcpToolOutput(await target.execute(params.input));
		return { isError: res.isError, outputText: res.outputText };
	} finally {
		await client.close();
	}
}

export async function resetLiveTimers(mcpUrl: string, fullToken: string): Promise<void> {
	await cleanupActiveTimers(mcpUrl, fullToken);
}

export async function startLiveSeedTimer(
	mcpUrl: string,
	fullToken: string,
	activityId: string
): Promise<void> {
	await executeDirectMcpTool(mcpUrl, fullToken, 'start_timer', {
		kind: 'ACTIVITY',
		targetId: activityId
	});
}
