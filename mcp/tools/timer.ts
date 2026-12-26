import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/server';
import { db } from '#lib/server/db/index.js';
import { activityTodos } from '#lib/server/db/schema.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { completeRoutine } from '#lib/server/services/routine.service.js';
import {
	listActiveRoutineTimers,
	mutateRoutineTimer
} from '#lib/server/services/routine-timer.service.js';
import {
	addManualSession,
	startActivitySession,
	startPlanItemSession,
	startTodoSession,
	stopActivitySession
} from '#lib/server/services/session.service.js';
import { toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { requireScope } from '../auth.js';
import {
	assertDateInWindow,
	collectIgnoredParams,
	formatIgnoredParamsNote,
	mcpError
} from './helpers.js';

const TIMER_MUTATION_ANNOTATIONS = {
	readOnlyHint: false,
	destructiveHint: false,
	idempotentHint: false,
	openWorldHint: false
} as const;

const TimerKindSchema = z.enum(['ACTIVITY', 'TODO', 'PLAN_ITEM', 'ROUTINE']);

export function registerTimerTools(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerStartTimerTool(server, getAuth);
	registerStopTimerTool(server, getAuth);
	registerLogManualSessionTool(server, getAuth);
}

function registerStartTimerTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'start_timer',
		{
			title: 'Start Timer',
			description:
				'Starts a live timer for any TimeTrack item: ACTIVITY, TODO, PLAN_ITEM (work block / event / personal), or ROUTINE. Always call search_items first when the user names an item so you get its exact kind and pure UUID; never invent placeholder UUIDs.',
			inputSchema: z.object({
				kind: TimerKindSchema.describe('Item type to time: ACTIVITY, TODO, PLAN_ITEM, or ROUTINE.'),
				targetId: z
					.string()
					.uuid()
					.describe('Pure UUID of the activity, todo, daily plan item, or routine to start.'),
				todoId: z
					.string()
					.uuid()
					.optional()
					.describe('Optional UUID of an open todo (only needed when kind is ACTIVITY).'),
				pomodoroMinutes: z
					.number()
					.int()
					.min(1)
					.max(240)
					.optional()
					.describe('Optional Pomodoro countdown in minutes (ACTIVITY, TODO, or PLAN_ITEM).'),
				mode: z
					.enum(['stopwatch', 'countdown'])
					.optional()
					.describe('Timer mode for ROUTINE (default: stopwatch).')
			}),
			outputSchema: z.object({
				kind: TimerKindSchema,
				targetId: z.string(),
				sessionId: z.string().optional(),
				activityId: z.string().optional(),
				todoId: z.string().optional(),
				mode: z.enum(['stopwatch', 'countdown']).optional(),
				alreadyRunning: z.boolean().optional(),
				resumed: z.boolean().optional(),
				ignoredParams: z.array(z.string()).optional()
			}),
			annotations: TIMER_MUTATION_ANNOTATIONS
		},
		async ({ kind, targetId, todoId, pomodoroMinutes, mode }) => {
			const guard = requireScope(getAuth, 'timer');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (kind === 'ROUTINE') {
				const resolvedMode = mode ?? 'stopwatch';
				const ignoredParams = collectIgnoredParams({ pomodoroMinutes, todoId });
				const res = await mutateRoutineTimer(auth.user.id, targetId, {
					action: 'start',
					mode: resolvedMode
				});
				if (!res.ok) {
					return mcpError(
						'Routine not found. Call search_items first to resolve a valid ROUTINE UUID.',
						'NOT_FOUND'
					);
				}
				const alreadyRunning = res.startState === 'already_running';
				const resumed = res.startState === 'resumed';
				const verb = alreadyRunning
					? 'Routine timer was already running'
					: resumed
						? 'Routine timer resumed'
						: 'Routine timer started';
				return {
					content: [
						{
							type: 'text',
							text: `${verb} for routine ${targetId} (mode: ${resolvedMode}).${formatIgnoredParamsNote(kind, ignoredParams)}`
						}
					],
					structuredContent: {
						kind,
						targetId,
						mode: resolvedMode,
						...(alreadyRunning ? { alreadyRunning: true } : {}),
						...(resumed ? { resumed: true } : {}),
						...(ignoredParams.length > 0 ? { ignoredParams } : {})
					}
				};
			}

			if (kind === 'TODO') {
				const ignoredParams = collectIgnoredParams({ todoId, mode });
				const res = await startTodoSession(auth.user.id, targetId, {
					...(pomodoroMinutes !== undefined ? { pomodoroMinutes } : {})
				});
				if (!res.ok) {
					const code = res.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'ALREADY_ACTIVE';
					const hint =
						res.error === 'NOT_FOUND'
							? 'Todo not found. Call search_items first to resolve a valid TODO UUID.'
							: 'A timer is already running for this todo or its parent activity. Call get_active_timers and stop_timer first.';
					return mcpError(hint, code);
				}
				return {
					content: [
						{
							type: 'text',
							text: `Todo timer started (session ${res.sessionId}) for todo ${res.todoId} (activity ${res.activityId}).${formatIgnoredParamsNote(kind, ignoredParams)}`
						}
					],
					structuredContent: {
						kind,
						targetId,
						sessionId: res.sessionId,
						activityId: res.activityId,
						todoId: res.todoId,
						...(ignoredParams.length > 0 ? { ignoredParams } : {})
					}
				};
			}

			if (kind === 'PLAN_ITEM') {
				const ignoredParams = collectIgnoredParams({ todoId, mode });
				const res = await startPlanItemSession(auth.user.id, targetId, {
					...(pomodoroMinutes !== undefined ? { pomodoroMinutes } : {})
				});
				if (!res.ok) {
					const code = res.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'ALREADY_ACTIVE';
					const hint =
						res.error === 'NOT_FOUND'
							? 'Plan item not found. Call search_items or get_today_agenda to resolve a valid PLAN_ITEM UUID.'
							: 'A timer is already running for this plan item. Call get_active_timers and stop_timer first.';
					return mcpError(hint, code);
				}
				return {
					content: [
						{
							type: 'text',
							text: `Plan item timer started (session ${res.sessionId}) for plan item ${targetId}.${formatIgnoredParamsNote(kind, ignoredParams)}`
						}
					],
					structuredContent: {
						kind,
						targetId,
						sessionId: res.sessionId,
						...(ignoredParams.length > 0 ? { ignoredParams } : {})
					}
				};
			}

			const ignoredParams = collectIgnoredParams({ mode });

			if (todoId) {
				const [ownedTodo] = await db
					.select({ id: activityTodos.id })
					.from(activityTodos)
					.where(
						and(
							eq(activityTodos.id, todoId),
							eq(activityTodos.activityId, targetId),
							eq(activityTodos.userId, auth.user.id)
						)
					)
					.limit(1);
				if (!ownedTodo) {
					return mcpError(
						`Todo "${todoId}" does not belong to activity "${targetId}". Call search_items to verify the todo and its parent activity.`,
						'CONFLICT'
					);
				}
			}

			const res = await startActivitySession(auth.user.id, targetId, {
				...(todoId ? { todoId } : {}),
				...(pomodoroMinutes !== undefined ? { pomodoroMinutes } : {})
			});

			if (!res.ok) {
				const code = res.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'ALREADY_ACTIVE';
				const hint =
					res.error === 'NOT_FOUND'
						? 'Activity not found. Call search_items or get_activities first to resolve a valid ACTIVITY UUID.'
						: 'A timer is already running for this activity. Call get_active_timers and stop_timer first.';
				return mcpError(hint, code);
			}

			return {
				content: [
					{
						type: 'text',
						text: `Activity timer started (session ${res.sessionId}) for activity ${targetId}.${formatIgnoredParamsNote(kind, ignoredParams)}`
					}
				],
				structuredContent: {
					kind,
					targetId,
					sessionId: res.sessionId,
					activityId: targetId,
					...(res.todoId !== null ? { todoId: res.todoId } : {}),
					...(ignoredParams.length > 0 ? { ignoredParams } : {})
				}
			};
		}
	);
}

function registerStopTimerTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'stop_timer',
		{
			title: 'Stop Timer',
			description:
				'Stops a running timer for an ACTIVITY, TODO, PLAN_ITEM, or ROUTINE. Always call get_active_timers (or get_today_agenda) first to get the active kind and targetId. For ROUTINE, defaults to completing the routine (or can pause/discard).',
			inputSchema: z.object({
				kind: TimerKindSchema.describe(
					'Entity type of the running timer: ACTIVITY, TODO, PLAN_ITEM, or ROUTINE.'
				),
				targetId: z
					.string()
					.uuid()
					.describe('UUID of the active activityId, todoId, planItemId, sessionId, or routineId.'),
				notes: z
					.string()
					.max(1000)
					.optional()
					.describe('Optional notes to record when stopping or completing.'),
				markTodoDone: z
					.boolean()
					.optional()
					.describe('If linked to a todo, mark the todo as DONE (ACTIVITY/TODO, default: false).'),
				markPlanItemDone: z
					.boolean()
					.optional()
					.describe('Mark the plan item completed (PLAN_ITEM only, default: false).'),
				routineAction: z
					.enum(['complete', 'pause', 'discard'])
					.optional()
					.describe('For ROUTINE timers: complete (default), pause, or discard without logging.')
			}),
			outputSchema: z.object({
				kind: TimerKindSchema,
				targetId: z.string(),
				sessionId: z.string().optional(),
				completionId: z.string().optional(),
				routineAction: z.enum(['complete', 'pause', 'discard']).optional(),
				markedTodoDone: z.boolean().optional(),
				markedPlanItemDone: z.boolean().optional(),
				ignoredParams: z.array(z.string()).optional()
			}),
			annotations: {
				...TIMER_MUTATION_ANNOTATIONS,
				destructiveHint: true
			}
		},
		async ({ kind, targetId, notes, markTodoDone, markPlanItemDone, routineAction }) => {
			const guard = requireScope(getAuth, 'timer');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (kind === 'ROUTINE') {
				const action = routineAction ?? 'complete';
				const ignoredParams = collectIgnoredParams({
					markTodoDone,
					markPlanItemDone,
					...(action !== 'complete' ? { notes } : {})
				});

				if (action === 'pause' || action === 'discard') {
					const res = await mutateRoutineTimer(auth.user.id, targetId, { action });
					if (!res.ok) {
						const code = res.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'CONFLICT';
						const hint =
							res.error === 'NOT_FOUND'
								? 'Routine not found.'
								: 'No active routine timer found for this routineId. Call get_active_timers first.';
						return mcpError(hint, code);
					}
					return {
						content: [
							{
								type: 'text',
								text: `Routine timer ${action === 'pause' ? 'paused' : 'discarded'} for routine ${targetId}.${formatIgnoredParamsNote(kind, ignoredParams)}`
							}
						],
						structuredContent: {
							kind,
							targetId,
							routineAction: action,
							...(ignoredParams.length > 0 ? { ignoredParams } : {})
						}
					};
				}

				const activeRoutines = await listActiveRoutineTimers(auth.user.id);
				const hasActiveTimer = activeRoutines.some((rt) => rt.routineId === targetId);
				if (!hasActiveTimer) {
					return mcpError(
						'No active routine timer found for this routineId. Call get_active_timers first.',
						'NOT_FOUND'
					);
				}

				const { activeDateStr } = resolveActiveDay(
					new Date(),
					auth.user.timezone,
					auth.user.wakeTime,
					auth.user.bedTime
				);
				const res = await completeRoutine(auth.user.id, auth.user.timezone, {
					routineId: targetId,
					...(notes !== undefined ? { notes } : {}),
					activeDateStr
				});
				if (!res.ok) {
					return mcpError('Routine not found.', 'NOT_FOUND');
				}
				return {
					content: [
						{
							type: 'text',
							text: `Routine ${targetId} completed (completion ${res.completionId}).${formatIgnoredParamsNote(kind, ignoredParams)}`
						}
					],
					structuredContent: {
						kind,
						targetId,
						completionId: res.completionId,
						routineAction: 'complete' as const,
						...(ignoredParams.length > 0 ? { ignoredParams } : {})
					}
				};
			}

			const ignoredParams = collectIgnoredParams({
				routineAction,
				...(kind === 'PLAN_ITEM' ? { markTodoDone } : { markPlanItemDone })
			});
			const todoDone = kind === 'PLAN_ITEM' ? false : (markTodoDone ?? false);
			const planDone = kind === 'PLAN_ITEM' ? (markPlanItemDone ?? false) : false;

			const res = await stopActivitySession(auth.user.id, targetId, {
				...(notes !== undefined ? { notes } : {}),
				markTodoDone: todoDone,
				markPlanItemDone: planDone
			});

			if (!res.ok) {
				return mcpError(
					'No active timer found for this targetId. Call get_active_timers to inspect running timers.',
					'NOT_FOUND'
				);
			}

			return {
				content: [
					{
						type: 'text',
						text: `${kind} timer stopped (session ${res.sessionId}) for target ${targetId}.${formatIgnoredParamsNote(kind, ignoredParams)}`
					}
				],
				structuredContent: {
					kind,
					targetId,
					sessionId: res.sessionId,
					markedTodoDone: todoDone,
					markedPlanItemDone: planDone,
					...(ignoredParams.length > 0 ? { ignoredParams } : {})
				}
			};
		}
	);
}

function registerLogManualSessionTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'log_manual_session',
		{
			title: 'Log Manual Session',
			description:
				'Logs an already-completed offline work session for an ACTIVITY (within the last 7 days up to today). Call search_items or get_activities first to resolve a real activityId.',
			inputSchema: z.object({
				activityId: z.string().uuid().describe('UUID of the TimeTrack activity.'),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe(
						'Session date in YYYY-MM-DD (defaults to today; allowed range: -7 days..today).'
					),
				startTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.describe('Local start time in HH:MM 24h format.'),
				durationMinutes: z
					.number()
					.int()
					.min(1)
					.max(720)
					.describe('Duration of the session in minutes (1-720).'),
				todoId: z
					.string()
					.uuid()
					.optional()
					.describe('Optional todo UUID linked to this activity.'),
				notes: z.string().trim().max(1000).optional()
			}),
			outputSchema: z.object({
				sessionId: z.string(),
				activityId: z.string(),
				date: z.string(),
				startTime: z.string(),
				durationMinutes: z.number()
			}),
			annotations: TIMER_MUTATION_ANNOTATIONS
		},
		async ({ activityId, date, startTime, durationMinutes, todoId, notes }) => {
			const guard = requireScope(getAuth, 'timer');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const now = new Date();
			// Manual sessions produce wall-clock timestamptz instants, so date must be a real local calendar day
			// (not the logical overnight activeDay, which would shift post-midnight HH:MM timestamps by 24h).
			const calendarDateStr = toLocalDateString(now, auth.user.timezone);
			const targetDate = date ?? calendarDateStr;
			const windowErr = assertDateInWindow({
				targetDate,
				referenceDate: calendarDateStr,
				minDelta: -7,
				maxDelta: 0,
				windowLabel: 'manual session'
			});
			if (windowErr) return windowErr;

			const [hh, mm] = startTime.split(':').map(Number);
			const startAt = zonedDateTimeToUtc(targetDate, hh, mm, 0, auth.user.timezone);
			const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);

			if (endAt.getTime() > now.getTime()) {
				return mcpError(
					'Manual sessions cannot end in the future. Adjust date, startTime, or durationMinutes.',
					'VALIDATION_ERROR'
				);
			}

			const res = await addManualSession(auth.user.id, {
				activityId,
				startAt,
				endAt,
				...(todoId ? { todoId } : {}),
				...(notes !== undefined ? { notes } : {})
			});

			if (!res.ok) {
				const code = res.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'VALIDATION_ERROR';
				const hint =
					res.error === 'NOT_FOUND'
						? 'Activity not found. Call search_items or get_activities first to resolve a valid activityId.'
						: 'Invalid session time range.';
				return mcpError(hint, code);
			}

			return {
				content: [
					{
						type: 'text',
						text: `Logged manual session (id: ${res.sessionId}) of ${durationMinutes}m on ${targetDate} at ${startTime}.`
					}
				],
				structuredContent: {
					sessionId: res.sessionId,
					activityId,
					date: targetDate,
					startTime,
					durationMinutes
				}
			};
		}
	);
}
