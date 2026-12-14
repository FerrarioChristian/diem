import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { completeRoutine } from '#lib/server/services/routine.service.js';
import { mutateRoutineTimer } from '#lib/server/services/routine-timer.service.js';
import {
	startActivitySession,
	startPlanItemSession,
	stopActivitySession
} from '#lib/server/services/session.service.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { requireScope } from '../auth.js';

const TIMER_MUTATION_ANNOTATIONS = {
	readOnlyHint: false,
	destructiveHint: false,
	idempotentHint: false,
	openWorldHint: false
} as const;

const TimerKindSchema = z.enum(['ACTIVITY', 'PLAN_ITEM', 'ROUTINE']);

export function registerTimerTools(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerStartTimerTool(server, getAuth);
	registerStopTimerTool(server, getAuth);
}

function registerStartTimerTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'start_timer',
		{
			title: 'Start Timer',
			description:
				'Starts a live timer for an ACTIVITY (optionally linked to a todo), a daily PLAN_ITEM (work block / event / personal), or a ROUTINE. Always call get_activities or get_today_agenda first to get real UUIDs; never invent placeholder UUIDs.',
			inputSchema: z.object({
				kind: TimerKindSchema.describe('Entity type to time: ACTIVITY, PLAN_ITEM, or ROUTINE.'),
				targetId: z
					.string()
					.uuid()
					.describe('UUID of the activity, daily plan item, or routine to start.'),
				todoId: z
					.string()
					.uuid()
					.optional()
					.describe('Optional UUID of an open todo (ACTIVITY only).'),
				pomodoroMinutes: z
					.number()
					.int()
					.min(1)
					.max(240)
					.optional()
					.describe('Optional Pomodoro countdown in minutes (ACTIVITY or PLAN_ITEM).'),
				mode: z
					.enum(['stopwatch', 'countdown'])
					.optional()
					.describe('Timer mode for ROUTINE (default: stopwatch).')
			}),
			outputSchema: z.object({
				kind: TimerKindSchema,
				targetId: z.string(),
				sessionId: z.string().optional(),
				todoId: z.string().optional(),
				mode: z.enum(['stopwatch', 'countdown']).optional()
			}),
			annotations: TIMER_MUTATION_ANNOTATIONS
		},
		async ({ kind, targetId, todoId, pomodoroMinutes, mode }) => {
			const guard = requireScope(getAuth, 'timer');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (kind === 'ROUTINE') {
				const resolvedMode = mode ?? 'stopwatch';
				const res = await mutateRoutineTimer(auth.user.id, targetId, {
					action: 'start',
					mode: resolvedMode
				});
				if (!res.ok) {
					return {
						isError: true,
						content: [
							{
								type: 'text',
								text: 'Routine not found. Call get_today_agenda to inspect valid routine IDs.'
							}
						]
					};
				}
				return {
					content: [
						{
							type: 'text',
							text: `Routine timer started for routine ${targetId} (mode: ${resolvedMode}).`
						}
					],
					structuredContent: {
						kind,
						targetId,
						mode: resolvedMode
					}
				};
			}

			if (kind === 'PLAN_ITEM') {
				const res = await startPlanItemSession(auth.user.id, targetId, {
					...(pomodoroMinutes !== undefined ? { pomodoroMinutes } : {})
				});
				if (!res.ok) {
					const hint =
						res.error === 'NOT_FOUND'
							? 'Plan item not found. Call get_today_agenda to inspect valid plan item IDs.'
							: 'A timer is already running for this plan item. Call stop_timer first.';
					return {
						isError: true,
						content: [{ type: 'text', text: hint }]
					};
				}
				return {
					content: [
						{
							type: 'text',
							text: `Plan item timer started (session ${res.sessionId}) for plan item ${targetId}.`
						}
					],
					structuredContent: {
						kind,
						targetId,
						sessionId: res.sessionId
					}
				};
			}

			const res = await startActivitySession(auth.user.id, targetId, {
				...(todoId ? { todoId } : {}),
				...(pomodoroMinutes !== undefined ? { pomodoroMinutes } : {})
			});

			if (!res.ok) {
				const hint =
					res.error === 'NOT_FOUND'
						? 'Activity not found. Call get_activities first to resolve a valid activityId.'
						: 'A timer is already running for this activity. Call stop_timer first if you want to stop it.';
				return {
					isError: true,
					content: [{ type: 'text', text: hint }]
				};
			}

			return {
				content: [
					{
						type: 'text',
						text: `Activity timer started (session ${res.sessionId}) for activity ${targetId}.`
					}
				],
				structuredContent: {
					kind,
					targetId,
					sessionId: res.sessionId,
					...(res.todoId !== null ? { todoId: res.todoId } : {})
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
				'Stops a running timer for an ACTIVITY, PLAN_ITEM, or ROUTINE. For ROUTINE, defaults to completing the routine (or can pause/discard). Call get_today_agenda to see active timers.',
			inputSchema: z.object({
				kind: TimerKindSchema.describe(
					'Entity type of the running timer: ACTIVITY, PLAN_ITEM, or ROUTINE.'
				),
				targetId: z
					.string()
					.uuid()
					.describe('UUID of the active activityId, planItemId, or routineId.'),
				notes: z
					.string()
					.max(1000)
					.optional()
					.describe('Optional notes to record when stopping or completing.'),
				markTodoDone: z
					.boolean()
					.optional()
					.describe('If linked to a todo, mark the todo as DONE (ACTIVITY only, default: false).'),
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
				markedPlanItemDone: z.boolean().optional()
			}),
			annotations: TIMER_MUTATION_ANNOTATIONS
		},
		async ({ kind, targetId, notes, markTodoDone, markPlanItemDone, routineAction }) => {
			const guard = requireScope(getAuth, 'timer');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (kind === 'ROUTINE') {
				const action = routineAction ?? 'complete';

				if (action === 'pause' || action === 'discard') {
					const res = await mutateRoutineTimer(auth.user.id, targetId, { action });
					if (!res.ok) {
						const hint =
							res.error === 'NOT_FOUND'
								? 'Routine not found.'
								: 'No active routine timer found for this routineId.';
						return {
							isError: true,
							content: [{ type: 'text', text: hint }]
						};
					}
					return {
						content: [
							{
								type: 'text',
								text: `Routine timer ${action === 'pause' ? 'paused' : 'discarded'} for routine ${targetId}.`
							}
						],
						structuredContent: {
							kind,
							targetId,
							routineAction: action
						}
					};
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
					return {
						isError: true,
						content: [{ type: 'text', text: 'Routine not found.' }]
					};
				}
				return {
					content: [
						{
							type: 'text',
							text: `Routine ${targetId} completed (completion ${res.completionId}).`
						}
					],
					structuredContent: {
						kind,
						targetId,
						completionId: res.completionId,
						routineAction: 'complete' as const
					}
				};
			}

			const todoDone = markTodoDone ?? false;
			const planDone = markPlanItemDone ?? false;

			const res = await stopActivitySession(auth.user.id, targetId, {
				...(notes !== undefined ? { notes } : {}),
				markTodoDone: todoDone,
				markPlanItemDone: planDone
			});

			if (!res.ok) {
				return {
					isError: true,
					content: [
						{
							type: 'text',
							text: 'No active timer found for this targetId. Call get_today_agenda to inspect activeSessions.'
						}
					]
				};
			}

			return {
				content: [
					{
						type: 'text',
						text: `${kind} timer stopped (session ${res.sessionId}) for target ${targetId}.`
					}
				],
				structuredContent: {
					kind,
					targetId,
					sessionId: res.sessionId,
					markedTodoDone: todoDone,
					markedPlanItemDone: planDone
				}
			};
		}
	);
}
