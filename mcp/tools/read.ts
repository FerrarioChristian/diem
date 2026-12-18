import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { getTodayCommandCenter, type TodayAgendaItem } from '#lib/server/services/today.service.js';
import { listActivitiesWithSummary } from '#lib/server/services/activity.service.js';
import {
	computeElapsedFromTimer,
	listActiveRoutineTimers
} from '#lib/server/services/routine-timer.service.js';
import {
	getTomorrowPlannerData,
	type TomorrowPlanItem
} from '#lib/server/services/tomorrow.service.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { requireScope } from '../auth.js';

const READ_ONLY_ANNOTATIONS = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
} as const;

const AgendaItemSchema = z.object({
	id: z.string(),
	kind: z.enum(['ROUTINE', 'TODO', 'PLAN']),
	title: z.string(),
	time: z.string().optional(),
	timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']),
	focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
	estimatedMinutes: z.number().optional(),
	trackedMinutes: z.number(),
	completed: z.boolean(),
	isOverdue: z.boolean(),
	daysOverdue: z.number(),
	categoryName: z.string().optional()
});

const ActiveSessionSchema = z.object({
	id: z.string(),
	activityId: z.string().optional(),
	planItemId: z.string().optional(),
	activityName: z.string(),
	todoTitle: z.string().optional(),
	focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
	startAt: z.string()
});

const ActiveRoutineTimerSchema = z.object({
	routineId: z.string(),
	routineName: z.string(),
	sessionGroup: z.string(),
	mode: z.enum(['stopwatch', 'countdown']),
	elapsedMinutes: z.number(),
	isPaused: z.boolean()
});

const TodayAgendaOutputSchema = z.object({
	activeDateStr: z.string(),
	currentTimeHHMM: z.string(),
	budget: z.object({
		wakingRemainingMinutes: z.number(),
		plannedTotalMinutes: z.number(),
		plannedRemainingMinutes: z.number(),
		trackedWallClockMinutes: z.number(),
		remainingFreeMinutes: z.number(),
		completedItemCount: z.number(),
		totalItemCount: z.number()
	}),
	activeSessions: z.array(ActiveSessionSchema),
	activeRoutineTimers: z.array(ActiveRoutineTimerSchema),
	scheduled: z.array(AgendaItemSchema),
	flexible: z.array(AgendaItemSchema),
	completedToday: z
		.array(
			z.object({
				id: z.string(),
				kind: z.enum(['ROUTINE', 'TODO']),
				title: z.string()
			})
		)
		.optional()
});

export function registerReadTools(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerGetTodayAgendaTool(server, getAuth);
	registerGetActivitiesTool(server, getAuth);
	registerGetTomorrowPlanTool(server, getAuth);
	registerGetBacklogTool(server, getAuth);
}

type TodayAgendaOutput = z.infer<typeof TodayAgendaOutputSchema>;

function extractPureUuid(item: {
	id: string;
	routineId?: string;
	todoId?: string;
	planItemId?: string;
}): string {
	return (
		item.routineId ?? item.todoId ?? item.planItemId ?? item.id.replace(/^(routine|todo|plan):/, '')
	);
}

function mapAgendaItem(item: TodayAgendaItem) {
	return {
		id: extractPureUuid(item),
		kind: item.kind,
		title: item.title,
		...(item.time !== null ? { time: item.time } : {}),
		timeSlot: item.timeSlot,
		focusLevel: item.focusLevel,
		...(item.estimatedMinutes !== null ? { estimatedMinutes: item.estimatedMinutes } : {}),
		trackedMinutes: Math.round(item.trackedSeconds / 60),
		completed: item.completed,
		isOverdue: item.isOverdue,
		daysOverdue: item.daysOverdue,
		...(item.categoryName !== null ? { categoryName: item.categoryName } : {})
	};
}

function formatAgendaText(data: TodayAgendaOutput): string {
	const lines: string[] = [
		`Today (${data.activeDateStr}, now ${data.currentTimeHHMM}):`,
		`- Budget: ${data.budget.trackedWallClockMinutes}m tracked | ${data.budget.plannedRemainingMinutes}m planned left | ${data.budget.remainingFreeMinutes}m free (${data.budget.completedItemCount}/${data.budget.totalItemCount} done)`
	];

	if (data.activeSessions.length > 0) {
		lines.push('- Active timers:');
		for (const s of data.activeSessions) {
			const todoPart = s.todoTitle ? ` (${s.todoTitle})` : '';
			const kind = s.planItemId ? 'PLAN_ITEM' : 'ACTIVITY';
			const targetId = s.planItemId ?? s.activityId ?? s.id;
			lines.push(
				`  - ${s.activityName}${todoPart} (kind: ${kind}, targetId: ${targetId}, sessionId: ${s.id}) [${s.focusLevel}] since ${s.startAt}`
			);
		}
	}

	if (data.activeRoutineTimers.length > 0) {
		lines.push('- Active routine timers:');
		for (const rt of data.activeRoutineTimers) {
			const state = rt.isPaused ? 'paused' : 'running';
			lines.push(
				`  - ${rt.routineName} [${rt.sessionGroup}] (kind: ROUTINE, targetId: ${rt.routineId}, ${rt.mode}, ${rt.elapsedMinutes}m, ${state})`
			);
		}
	}

	if (data.scheduled.length > 0) {
		lines.push('- Scheduled:');
		for (const item of data.scheduled) {
			const mark = item.completed ? '[x]' : '[ ]';
			const est = item.estimatedMinutes ? ` ~${item.estimatedMinutes}m` : '';
			const overdue = item.isOverdue ? ` (${item.daysOverdue}d overdue)` : '';
			lines.push(
				`  - ${mark} ${item.time ?? '--:--'} ${item.title} (${item.kind}, id: ${item.id}, ${item.focusLevel}${est})${overdue}`
			);
		}
	}

	if (data.flexible.length > 0) {
		lines.push('- Flexible / Anytime:');
		for (const item of data.flexible) {
			const mark = item.completed ? '[x]' : '[ ]';
			const est = item.estimatedMinutes ? ` ~${item.estimatedMinutes}m` : '';
			lines.push(
				`  - ${mark} ${item.title} (${item.kind}, id: ${item.id}, ${item.timeSlot}, ${item.focusLevel}${est})`
			);
		}
	}

	if (data.completedToday && data.completedToday.length > 0) {
		lines.push(`- Completed today (${data.completedToday.length}):`);
		for (const c of data.completedToday) {
			lines.push(`  - [x] ${c.title} (${c.kind})`);
		}
	}

	return lines.join('\n');
}

function registerGetTodayAgendaTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'get_today_agenda',
		{
			title: 'Get Today Agenda',
			description:
				"Returns the user's active TimeTrack day agenda, daily time budget, active timers, scheduled blocks, and flexible items. If an expected today item is not found, retry with includeCompleted: true in case it was already completed.",
			inputSchema: z.object({
				includeCompleted: z
					.boolean()
					.optional()
					.describe('Include routines and todos already completed today (default: false).')
			}),
			outputSchema: TodayAgendaOutputSchema,
			annotations: READ_ONLY_ANNOTATIONS
		},
		async ({ includeCompleted }) => {
			const guard = requireScope(getAuth, 'read');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const showCompleted = includeCompleted ?? false;
			const [data, routineTimers] = await Promise.all([
				getTodayCommandCenter(auth.user),
				listActiveRoutineTimers(auth.user.id)
			]);

			const structured: TodayAgendaOutput = {
				activeDateStr: data.dayCycle.activeDateStr,
				currentTimeHHMM: data.currentTimeHHMM,
				budget: {
					wakingRemainingMinutes: data.budget.wakingRemainingMinutes,
					plannedTotalMinutes: data.budget.plannedTotalMinutes,
					plannedRemainingMinutes: data.budget.plannedRemainingMinutes,
					trackedWallClockMinutes: data.budget.trackedWallClockMinutes,
					remainingFreeMinutes: data.budget.remainingFreeMinutes,
					completedItemCount: data.budget.completedItemCount,
					totalItemCount: data.budget.totalItemCount
				},
				activeSessions: data.activeSessions.map((s) => ({
					id: s.id,
					...(s.activityId !== null ? { activityId: s.activityId } : {}),
					...(s.planItemId !== null ? { planItemId: s.planItemId } : {}),
					activityName: s.activityName,
					...(s.todoTitle !== null ? { todoTitle: s.todoTitle } : {}),
					focusLevel: s.focusLevel,
					startAt: s.startAt
				})),
				activeRoutineTimers: routineTimers.map((rt) => ({
					routineId: rt.routineId,
					routineName: rt.routineName,
					sessionGroup: rt.sessionGroup,
					mode: rt.mode,
					elapsedMinutes: Math.round(
						computeElapsedFromTimer({
							accumulatedSeconds: rt.accumulatedSeconds,
							segmentStartedAt: rt.segmentStartedAt ? new Date(rt.segmentStartedAt) : null
						}) / 60
					),
					isPaused: rt.segmentStartedAt === null
				})),
				scheduled: data.agendaScheduled.map(mapAgendaItem),
				flexible: data.agendaFlexible.map(mapAgendaItem),
				...(showCompleted
					? {
							completedToday: [
								...data.completedRoutinesToday.map((r) => ({
									id: r.id,
									kind: 'ROUTINE' as const,
									title: r.name
								})),
								...data.completedTodosToday.map((t) => ({
									id: t.id,
									kind: 'TODO' as const,
									title: t.title
								}))
							]
						}
					: {})
			};

			return {
				content: [{ type: 'text', text: formatAgendaText(structured) }],
				structuredContent: structured
			};
		}
	);
}

const ActivitiesOutputSchema = z.object({
	activities: z.array(
		z.object({
			id: z.string(),
			name: z.string(),
			categoryName: z.string().optional(),
			focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
			defaultEstimatedMinutes: z.number().optional(),
			isFavorite: z.boolean(),
			isArchived: z.boolean(),
			isActiveTimer: z.boolean(),
			weekMinutes: z.number(),
			openTodoCount: z.number()
		})
	)
});

function registerGetActivitiesTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'get_activities',
		{
			title: 'Get Activities',
			description:
				'Lists the user’s TimeTrack activities with their IDs, categories, focus levels, weekly tracked minutes, and open todo counts. Call this before starting a timer or planning an item to resolve the right activityId.',
			inputSchema: z.object({
				includeArchived: z
					.boolean()
					.optional()
					.describe('Include archived activities (default: false).')
			}),
			outputSchema: ActivitiesOutputSchema,
			annotations: READ_ONLY_ANNOTATIONS
		},
		async ({ includeArchived }) => {
			const guard = requireScope(getAuth, 'read');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const showArchived = includeArchived ?? false;
			const all = await listActivitiesWithSummary(auth.user.id, auth.user.timezone);
			const filtered = showArchived ? all : all.filter((a) => a.archivedAt === null);

			const structured = {
				activities: filtered.map((a) => ({
					id: a.id,
					name: a.name,
					...(a.categoryName !== null ? { categoryName: a.categoryName } : {}),
					focusLevel: a.focusLevel,
					...(a.defaultEstimatedMinutes !== null
						? { defaultEstimatedMinutes: a.defaultEstimatedMinutes }
						: {}),
					isFavorite: a.isFavorite,
					isArchived: a.archivedAt !== null,
					isActiveTimer: a.activeSessionStartAt !== null,
					weekMinutes: Math.round(a.weekSeconds / 60),
					openTodoCount: a.openTodoCount
				}))
			};

			const lines = [
				`Activities (${structured.activities.length}):`,
				...structured.activities.map((a) => {
					const cat = a.categoryName ? ` [${a.categoryName}]` : '';
					const fav = a.isFavorite ? ' ★' : '';
					const active = a.isActiveTimer ? ' (ACTIVE)' : '';
					return `- ${a.name}${cat}${fav}${active} — id: ${a.id}, focus: ${a.focusLevel}, week: ${a.weekMinutes}m, openTodos: ${a.openTodoCount}`;
				})
			];

			return {
				content: [{ type: 'text', text: lines.join('\n') }],
				structuredContent: structured
			};
		}
	);
}

const TomorrowItemSchema = z.object({
	id: z.string(),
	kind: z.enum(['ROUTINE', 'TODO', 'PLAN']),
	planCategory: z.enum(['WORK', 'ROUTINE', 'EVENT']),
	title: z.string(),
	time: z.string().optional(),
	timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']),
	focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
	estimatedMinutes: z.number().optional(),
	activityId: z.string().optional(),
	activityName: z.string().optional(),
	categoryName: z.string().optional(),
	overlappingWith: z.array(z.string()).optional()
});

const TomorrowPlanOutputSchema = z.object({
	tomorrowStr: z.string(),
	budget: z.object({
		wakingCapacityMinutes: z.number(),
		totalPlannedMinutes: z.number(),
		freeBufferMinutes: z.number(),
		overbookedMinutes: z.number(),
		utilizationPercent: z.number(),
		status: z.string()
	}),
	scheduledItems: z.array(TomorrowItemSchema),
	flexibleItems: z.array(TomorrowItemSchema)
});

function mapTomorrowItem(item: TomorrowPlanItem) {
	return {
		id: extractPureUuid(item),
		kind: item.kind,
		planCategory: item.planCategory,
		title: item.title,
		...(item.time !== null ? { time: item.time } : {}),
		timeSlot: item.timeSlot,
		focusLevel: item.focusLevel,
		...(item.estimatedMinutes !== null ? { estimatedMinutes: item.estimatedMinutes } : {}),
		...(item.activityId !== null ? { activityId: item.activityId } : {}),
		...(item.activityName !== null ? { activityName: item.activityName } : {}),
		...(item.categoryName !== null ? { categoryName: item.categoryName } : {}),
		...(item.overlappingWith.length > 0 ? { overlappingWith: item.overlappingWith } : {})
	};
}

function registerGetTomorrowPlanTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'get_tomorrow_plan',
		{
			title: 'Get Tomorrow Plan',
			description:
				"Returns tomorrow's planned schedule, capacity budget (free buffer / overbooked status), scheduled blocks, and flexible items.",
			inputSchema: z.object({}),
			outputSchema: TomorrowPlanOutputSchema,
			annotations: READ_ONLY_ANNOTATIONS
		},
		async () => {
			const guard = requireScope(getAuth, 'read');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const data = await getTomorrowPlannerData(auth.user);
			const structured = {
				tomorrowStr: data.tomorrowStr,
				budget: {
					wakingCapacityMinutes: data.budget.wakingCapacityMinutes,
					totalPlannedMinutes: data.budget.totalPlannedMinutes,
					freeBufferMinutes: data.budget.freeBufferMinutes,
					overbookedMinutes: data.budget.overbookedMinutes,
					utilizationPercent: data.budget.utilizationPercent,
					status: data.budget.status
				},
				scheduledItems: data.scheduledItems.map(mapTomorrowItem),
				flexibleItems: data.flexibleItems.map(mapTomorrowItem)
			};

			const lines = [
				`Tomorrow (${structured.tomorrowStr}) — status: ${structured.budget.status}`,
				`- Budget: ${structured.budget.totalPlannedMinutes}m planned / ${structured.budget.wakingCapacityMinutes}m capacity (${structured.budget.freeBufferMinutes}m free, ${structured.budget.overbookedMinutes}m overbooked)`
			];
			if (structured.scheduledItems.length > 0) {
				lines.push('- Scheduled:');
				for (const item of structured.scheduledItems) {
					const est = item.estimatedMinutes ? ` ~${item.estimatedMinutes}m` : '';
					const conflict = item.overlappingWith ? ' [OVERLAP]' : '';
					lines.push(
						`  - ${item.time ?? '--:--'} ${item.title} (${item.kind}, id: ${item.id}, ${item.planCategory}, ${item.focusLevel}${est})${conflict}`
					);
				}
			}
			if (structured.flexibleItems.length > 0) {
				lines.push('- Flexible:');
				for (const item of structured.flexibleItems) {
					const est = item.estimatedMinutes ? ` ~${item.estimatedMinutes}m` : '';
					lines.push(
						`  - ${item.title} (${item.kind}, id: ${item.id}, ${item.timeSlot}, ${item.focusLevel}${est})`
					);
				}
			}

			return {
				content: [{ type: 'text', text: lines.join('\n') }],
				structuredContent: structured
			};
		}
	);
}

const BacklogOutputSchema = z.object({
	todayStr: z.string(),
	tomorrowStr: z.string(),
	unfinishedToday: z.array(
		z.object({
			id: z.string(),
			kind: z.enum(['ROUTINE', 'TODO']),
			entityId: z.string(),
			title: z.string(),
			estimatedMinutes: z.number().optional(),
			focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
			isOverdue: z.boolean()
		})
	),
	backlogTodos: z.array(
		z.object({
			id: z.string(),
			activityId: z.string(),
			activityName: z.string(),
			title: z.string(),
			estimatedMinutes: z.number().optional(),
			focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']),
			timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE'])
		})
	)
});

function registerGetBacklogTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'get_backlog',
		{
			title: 'Get Backlog & Unfinished Today',
			description:
				'Returns unscheduled open todos in the backlog and unfinished items from today, ready to be triaged or planned for tomorrow. Note: todos already scheduled for today or tomorrow appear in get_today_agenda or get_tomorrow_plan instead.',
			inputSchema: z.object({}),
			outputSchema: BacklogOutputSchema,
			annotations: READ_ONLY_ANNOTATIONS
		},
		async () => {
			const guard = requireScope(getAuth, 'read');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const data = await getTomorrowPlannerData(auth.user);
			const structured = {
				todayStr: data.todayStr,
				tomorrowStr: data.tomorrowStr,
				unfinishedToday: data.unfinishedToday.map((item) => ({
					id: item.entityId,
					kind: item.kind,
					entityId: item.entityId,
					title: item.title,
					...(item.estimatedMinutes !== null ? { estimatedMinutes: item.estimatedMinutes } : {}),
					focusLevel: item.focusLevel,
					isOverdue: item.isOverdue
				})),
				backlogTodos: data.backlogTodos.map((t) => ({
					id: t.id,
					activityId: t.activityId,
					activityName: t.activityName,
					title: t.title,
					...(t.estimatedMinutes !== null ? { estimatedMinutes: t.estimatedMinutes } : {}),
					focusLevel: t.focusLevel,
					timeSlot: t.timeSlot
				}))
			};

			const lines = [
				`Backlog & Unfinished Today (${structured.todayStr} -> ${structured.tomorrowStr}):`,
				`- Unfinished today (${structured.unfinishedToday.length}):`,
				...structured.unfinishedToday.map((u) => {
					const est = u.estimatedMinutes ? ` ~${u.estimatedMinutes}m` : '';
					const overdue = u.isOverdue ? ' [OVERDUE]' : '';
					return `  - ${u.title} (${u.kind}, id: ${u.entityId}, ${u.focusLevel}${est})${overdue}`;
				}),
				`- Open unscheduled todos (${structured.backlogTodos.length}):`,
				...structured.backlogTodos.map((t) => {
					const est = t.estimatedMinutes ? ` ~${t.estimatedMinutes}m` : '';
					return `  - ${t.title} [${t.activityName}] (id: ${t.id}, ${t.focusLevel}${est})`;
				})
			];

			return {
				content: [{ type: 'text', text: lines.join('\n') }],
				structuredContent: structured
			};
		}
	);
}
