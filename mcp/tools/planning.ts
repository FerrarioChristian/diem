import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/server';
import { db } from '#lib/server/db/index.js';
import { activities, activityTodos, dailyPlanItems, routines } from '#lib/server/db/schema.js';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { sleepLogSchema } from '#lib/schemas/sleep.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { createPlanItem, reschedulePlanItem } from '#lib/server/services/calendar.service.js';
import { completeRoutine, postponeRoutine } from '#lib/server/services/routine.service.js';
import { stopActivitySession } from '#lib/server/services/session.service.js';
import { upsertSleepLog } from '#lib/server/services/sleep.service.js';
import { createTodo, rescheduleTodo } from '#lib/server/services/todo.service.js';
import { addDays } from '#lib/utils/date.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { requireScope } from '../auth.js';
import {
	assertDateInWindow,
	collectIgnoredParams,
	formatIgnoredParamsNote,
	formatZodIssues,
	mcpError
} from './helpers.js';

export function registerPlanningTools(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerPlanItemTool(server, getAuth);
	registerCreateTodoTool(server, getAuth);
	registerRescheduleItemTool(server, getAuth);
	registerCompleteItemTool(server, getAuth);
	registerLogSleepTool(server, getAuth);
}

function registerPlanItemTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'plan_item',
		{
			title: 'Plan Daily Item',
			description:
				'Adds a WORK_TARGET block (requires a real activityId from search_items/get_activities and plannedMinutes) or EVENT item to a day (defaults to tomorrow; allowed range: today..+14 days). Never invent placeholder UUIDs.',
			inputSchema: z.object({
				itemType: z.enum(['WORK_TARGET', 'EVENT']),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe(
						'Target date YYYY-MM-DD (defaults to tomorrow; allowed range: today..+14 days).'
					),
				title: z.string().trim().max(140).optional().describe('Title (required for EVENT items).'),
				activityId: z
					.string()
					.uuid()
					.optional()
					.describe(
						'Activity UUID (required for WORK_TARGET; call search_items or get_activities first).'
					),
				plannedMinutes: z
					.number()
					.int()
					.min(1)
					.max(720)
					.optional()
					.describe('Planned duration in minutes (1-720; required for WORK_TARGET).'),
				startTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('Optional start time in HH:MM 24h format.'),
				notes: z.string().trim().max(1000).optional()
			}),
			outputSchema: z.object({
				id: z.string(),
				date: z.string(),
				itemType: z.enum(['WORK_TARGET', 'EVENT'])
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false
			}
		},
		async (input) => {
			const guard = requireScope(getAuth, 'plan');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const { activeDateStr } = resolveActiveDay(
				new Date(),
				auth.user.timezone,
				auth.user.wakeTime,
				auth.user.bedTime
			);
			const targetDate = input.date ?? addDays(activeDateStr, 1);
			const windowErr = assertDateInWindow({
				targetDate,
				referenceDate: activeDateStr,
				minDelta: 0,
				maxDelta: 14,
				windowLabel: 'planning'
			});
			if (windowErr) return windowErr;

			const parsed = dailyPlanItemSchema.safeParse({
				date: targetDate,
				itemType: input.itemType,
				title: input.title ?? '',
				activityId: input.activityId,
				plannedMinutes: input.plannedMinutes,
				startTime: input.startTime,
				notes: input.notes
			});

			if (!parsed.success) {
				return mcpError(
					`Validation error: ${formatZodIssues(parsed.error.issues, 'Invalid plan item')}`
				);
			}

			if (parsed.data.itemType === 'WORK_TARGET') {
				const activityId = parsed.data.activityId;
				const [ownedActivity] = activityId
					? await db
							.select({ id: activities.id })
							.from(activities)
							.where(and(eq(activities.id, activityId), eq(activities.userId, auth.user.id)))
							.limit(1)
					: [];

				if (!ownedActivity) {
					return {
						isError: true,
						content: [
							{
								type: 'text',
								text: `Activity "${activityId ?? ''}" not found. Call search_items or get_activities first to resolve a real activityId (do not use placeholder UUIDs).`
							}
						]
					};
				}
			}

			const created = await createPlanItem(auth.user.id, parsed.data);
			const structured = {
				id: created.id,
				date: targetDate,
				itemType: input.itemType
			};

			return {
				content: [
					{
						type: 'text',
						text: `Planned ${input.itemType} item (id: ${created.id}) on ${targetDate}${input.startTime ? ` at ${input.startTime}` : ''}.`
					}
				],
				structuredContent: structured
			};
		}
	);
}

function registerCreateTodoTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'create_todo',
		{
			title: 'Create Todo',
			description:
				'Creates a new open TODO under an existing TimeTrack ACTIVITY (either unscheduled in the backlog, or planned on a date). Call search_items or get_activities first to resolve the activityId.',
			inputSchema: z.object({
				activityId: z.string().uuid().describe('UUID of the parent TimeTrack activity.'),
				title: z.string().trim().min(1).max(180).describe('Todo title.'),
				estimatedMinutes: z
					.number()
					.int()
					.min(1)
					.max(720)
					.optional()
					.describe('Optional estimated duration in minutes (1-720).'),
				plannedDate: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe('Optional planned date YYYY-MM-DD (omit to keep in unscheduled backlog).'),
				timeSlot: z
					.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE'])
					.optional()
					.describe('Optional time slot (default: FLEXIBLE).'),
				preferredTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('Optional preferred start time in HH:MM 24h format.'),
				notes: z.string().trim().max(1000).optional()
			}),
			outputSchema: z.object({
				id: z.string(),
				activityId: z.string(),
				title: z.string(),
				plannedDate: z.string().optional()
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false
			}
		},
		async ({
			activityId,
			title,
			estimatedMinutes,
			plannedDate,
			timeSlot,
			preferredTime,
			notes
		}) => {
			const guard = requireScope(getAuth, 'plan');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (plannedDate) {
				const { activeDateStr } = resolveActiveDay(
					new Date(),
					auth.user.timezone,
					auth.user.wakeTime,
					auth.user.bedTime
				);
				const windowErr = assertDateInWindow({
					targetDate: plannedDate,
					referenceDate: activeDateStr,
					minDelta: -30,
					maxDelta: 365,
					windowLabel: 'todo planning'
				});
				if (windowErr) return windowErr;
			}

			const res = await createTodo(auth.user.id, activityId, {
				title,
				estimatedMinutes: estimatedMinutes ?? null,
				plannedDate: plannedDate ?? null,
				timeSlot: timeSlot ?? 'FLEXIBLE',
				preferredTime: preferredTime ?? null,
				notes: notes ?? null
			});

			if (!res.ok) {
				return {
					isError: true,
					content: [
						{
							type: 'text',
							text: `Activity "${activityId}" not found. Call search_items or get_activities first to resolve a valid activityId.`
						}
					]
				};
			}

			return {
				content: [
					{
						type: 'text',
						text: `Created TODO "${title}" (id: ${res.id})${plannedDate ? ` planned for ${plannedDate}` : ' in backlog'}.`
					}
				],
				structuredContent: {
					id: res.id,
					activityId,
					title,
					...(plannedDate ? { plannedDate } : {})
				}
			};
		}
	);
}

function registerRescheduleItemTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'reschedule_item',
		{
			title: 'Reschedule Plan Item, Todo, or Routine',
			description:
				'Moves an existing PLAN_ITEM, TODO, or ROUTINE (postpones routine until date) to a new date and/or start time, returning the previous schedule for undo. Call search_items first to locate the exact kind and pure UUID (or check get_today_agenda, get_tomorrow_plan, and get_backlog).',
			inputSchema: z.object({
				kind: z.enum(['PLAN_ITEM', 'TODO', 'ROUTINE']),
				id: z
					.string()
					.uuid()
					.describe(
						'Pure UUID of the plan item, todo, or routine to reschedule (call search_items first).'
					),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.nullable()
					.optional()
					.describe(
						'New date in YYYY-MM-DD format (required for ROUTINE; pass null on TODO to unschedule back to backlog).'
					),
				startTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('New start time in HH:MM 24h format (PLAN_ITEM or TODO).'),
				plannedMinutes: z
					.number()
					.int()
					.min(1)
					.max(720)
					.optional()
					.describe('Optional updated duration in minutes (PLAN_ITEM only).')
			}),
			outputSchema: z.object({
				kind: z.enum(['PLAN_ITEM', 'TODO', 'ROUTINE']),
				id: z.string(),
				previousDate: z.string().optional(),
				previousTime: z.string().optional(),
				newDate: z.string().nullable().optional(),
				newTime: z.string().optional(),
				ignoredParams: z.array(z.string()).optional()
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ kind, id, date, startTime, plannedMinutes }) => {
			const guard = requireScope(getAuth, 'plan');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (typeof date === 'string') {
				const { activeDateStr } = resolveActiveDay(
					new Date(),
					auth.user.timezone,
					auth.user.wakeTime,
					auth.user.bedTime
				);
				const windowErr = assertDateInWindow({
					targetDate: date,
					referenceDate: activeDateStr,
					minDelta: -30,
					maxDelta: 90,
					windowLabel: 'reschedule'
				});
				if (windowErr) return windowErr;
			}

			if (kind === 'ROUTINE') {
				if (!date) {
					return mcpError(
						'Validation error: "date" (YYYY-MM-DD) is required when rescheduling/postponing a ROUTINE.'
					);
				}

				const ignoredParams = collectIgnoredParams({ startTime, plannedMinutes });
				const [existingRoutine] = await db
					.select({ postponedUntil: routines.postponedUntil })
					.from(routines)
					.where(and(eq(routines.id, id), eq(routines.userId, auth.user.id)))
					.limit(1);

				if (!existingRoutine) {
					return mcpError(`Routine "${id}" not found. Call search_items first.`);
				}

				await postponeRoutine(auth.user.id, id, date);

				return {
					content: [
						{
							type: 'text',
							text: `Postponed ROUTINE ${id} until ${date}.${formatIgnoredParamsNote(kind, ignoredParams)}`
						}
					],
					structuredContent: {
						kind,
						id,
						...(existingRoutine.postponedUntil
							? { previousDate: existingRoutine.postponedUntil }
							: {}),
						newDate: date,
						...(ignoredParams.length > 0 ? { ignoredParams } : {})
					}
				};
			}

			if (kind === 'PLAN_ITEM') {
				if (date === null) {
					return mcpError(
						'Validation error: PLAN_ITEM requires a valid YYYY-MM-DD date and cannot be unscheduled with null.'
					);
				}

				const [existing] = await db
					.select({ date: dailyPlanItems.date, startTime: dailyPlanItems.startTime })
					.from(dailyPlanItems)
					.where(and(eq(dailyPlanItems.id, id), eq(dailyPlanItems.userId, auth.user.id)))
					.limit(1);

				if (!existing) {
					return mcpError(`Plan item "${id}" not found. Call search_items first.`);
				}

				await reschedulePlanItem(auth.user.id, id, {
					...(date !== undefined ? { date } : {}),
					...(startTime !== undefined ? { startTime } : {}),
					...(plannedMinutes !== undefined ? { plannedMinutes } : {})
				});

				const structured = {
					kind,
					id,
					previousDate: existing.date,
					...(existing.startTime !== null ? { previousTime: existing.startTime } : {}),
					...(date !== undefined ? { newDate: date } : { newDate: existing.date }),
					...(startTime !== undefined
						? { newTime: startTime }
						: existing.startTime !== null
							? { newTime: existing.startTime }
							: {})
				};

				return {
					content: [
						{
							type: 'text',
							text: `Rescheduled PLAN_ITEM ${id} (was ${existing.date}${existing.startTime ? ` ${existing.startTime}` : ''}).`
						}
					],
					structuredContent: structured
				};
			}

			const ignoredParams = collectIgnoredParams({ plannedMinutes });
			const [existingTodo] = await db
				.select({
					plannedDate: activityTodos.plannedDate,
					preferredTime: activityTodos.preferredTime
				})
				.from(activityTodos)
				.where(and(eq(activityTodos.id, id), eq(activityTodos.userId, auth.user.id)))
				.limit(1);

			if (!existingTodo) {
				return mcpError(`Todo "${id}" not found. Call search_items first.`);
			}

			const nextDate = date !== undefined ? date : existingTodo.plannedDate;
			const nextTime =
				date === null ? null : startTime !== undefined ? startTime : existingTodo.preferredTime;

			await rescheduleTodo(auth.user.id, id, nextDate, nextTime);

			const structured = {
				kind,
				id,
				...(existingTodo.plannedDate !== null ? { previousDate: existingTodo.plannedDate } : {}),
				...(existingTodo.preferredTime !== null
					? { previousTime: existingTodo.preferredTime }
					: {}),
				...(nextDate !== null ? { newDate: nextDate } : { newDate: null }),
				...(nextTime !== null ? { newTime: nextTime } : {}),
				...(ignoredParams.length > 0 ? { ignoredParams } : {})
			};

			const actionSummary =
				date === null
					? `Unscheduled TODO ${id} back to backlog (was ${existingTodo.plannedDate ?? 'unscheduled'}).`
					: `Rescheduled TODO ${id} (was ${existingTodo.plannedDate ?? 'unscheduled'}${existingTodo.preferredTime ? ` ${existingTodo.preferredTime}` : ''}).`;

			return {
				content: [
					{
						type: 'text',
						text: `${actionSummary}${formatIgnoredParamsNote(kind, ignoredParams)}`
					}
				],
				structuredContent: structured
			};
		}
	);
}

function registerCompleteItemTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'complete_item',
		{
			title: 'Complete Todo, Plan Item, or Routine',
			description:
				'Marks an existing TODO, PLAN_ITEM, or ROUTINE as completed without requiring a running timer. Call search_items or get_today_agenda first to resolve the exact kind and pure UUID.',
			inputSchema: z.object({
				kind: z.enum(['TODO', 'PLAN_ITEM', 'ROUTINE']),
				id: z.string().uuid().describe('Pure UUID of the todo, plan item, or routine to complete.'),
				notes: z
					.string()
					.trim()
					.max(1000)
					.optional()
					.describe('Optional completion notes (used for ROUTINE).')
			}),
			outputSchema: z.object({
				kind: z.enum(['TODO', 'PLAN_ITEM', 'ROUTINE']),
				id: z.string(),
				alreadyCompleted: z.boolean().optional(),
				activeTimerStopped: z.boolean().optional(),
				completionId: z.string().optional()
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ kind, id, notes }) => {
			const guard = requireScope(getAuth, 'plan');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			if (kind === 'TODO') {
				const [existing] = await db
					.select({
						id: activityTodos.id,
						status: activityTodos.status,
						title: activityTodos.title
					})
					.from(activityTodos)
					.where(and(eq(activityTodos.id, id), eq(activityTodos.userId, auth.user.id)))
					.limit(1);

				if (!existing) {
					return mcpError(`Todo "${id}" not found. Call search_items first.`);
				}

				if (existing.status === 'DONE') {
					return {
						content: [{ type: 'text', text: `TODO "${existing.title}" (${id}) was already DONE.` }],
						structuredContent: { kind, id, alreadyCompleted: true, activeTimerStopped: false }
					};
				}

				// Atomically stop any active timer tracking this todo while marking it DONE.
				const stopped = await stopActivitySession(auth.user.id, id, {
					...(notes !== undefined ? { notes } : {}),
					markTodoDone: true
				});
				if (!stopped.ok) {
					await db
						.update(activityTodos)
						.set({ status: 'DONE', completedAt: new Date() })
						.where(and(eq(activityTodos.id, id), eq(activityTodos.userId, auth.user.id)));
				}
				return {
					content: [
						{
							type: 'text',
							text: `Marked TODO "${existing.title}" (${id}) as DONE${stopped.ok ? ' (stopped active timer)' : ''}.`
						}
					],
					structuredContent: {
						kind,
						id,
						alreadyCompleted: false,
						activeTimerStopped: stopped.ok
					}
				};
			}

			if (kind === 'PLAN_ITEM') {
				const [existing] = await db
					.select({
						id: dailyPlanItems.id,
						completed: dailyPlanItems.completed,
						title: dailyPlanItems.title
					})
					.from(dailyPlanItems)
					.where(and(eq(dailyPlanItems.id, id), eq(dailyPlanItems.userId, auth.user.id)))
					.limit(1);

				if (!existing) {
					return mcpError(`Plan item "${id}" not found. Call search_items first.`);
				}

				if (existing.completed) {
					return {
						content: [
							{ type: 'text', text: `PLAN_ITEM "${existing.title}" (${id}) was already completed.` }
						],
						structuredContent: { kind, id, alreadyCompleted: true, activeTimerStopped: false }
					};
				}

				const stopped = await stopActivitySession(auth.user.id, id, {
					...(notes !== undefined ? { notes } : {}),
					markPlanItemDone: true
				});
				if (!stopped.ok) {
					await db
						.update(dailyPlanItems)
						.set({ completed: true })
						.where(and(eq(dailyPlanItems.id, id), eq(dailyPlanItems.userId, auth.user.id)));
				}
				return {
					content: [
						{
							type: 'text',
							text: `Marked PLAN_ITEM "${existing.title}" (${id}) as completed${stopped.ok ? ' (stopped active timer)' : ''}.`
						}
					],
					structuredContent: {
						kind,
						id,
						alreadyCompleted: false,
						activeTimerStopped: stopped.ok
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
				routineId: id,
				...(notes !== undefined ? { notes } : {}),
				activeDateStr
			});

			if (!res.ok) {
				return {
					isError: true,
					content: [{ type: 'text', text: `Routine "${id}" not found. Call search_items first.` }]
				};
			}

			return {
				content: [
					{ type: 'text', text: `Completed ROUTINE ${id} (completion ${res.completionId}).` }
				],
				structuredContent: { kind, id, completionId: res.completionId }
			};
		}
	);
}

function registerLogSleepTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'log_sleep',
		{
			title: 'Log Sleep',
			description:
				'Logs or updates sleep duration and wake time for today (or a date within the last 7 days), automatically recalculating the daily waking time budget.',
			inputSchema: z.object({
				durationMinutes: z
					.number()
					.int()
					.min(15)
					.max(1440)
					.describe('Total sleep duration in minutes (e.g. 450 for 7h30m).'),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe('Date YYYY-MM-DD (defaults to today; allowed range: -7 days..today).'),
				bedTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('Optional bedtime in HH:MM 24h format.'),
				wakeTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('Optional wake-up time in HH:MM 24h format.'),
				quality: z
					.number()
					.int()
					.min(1)
					.max(5)
					.optional()
					.describe('Optional sleep quality score from 1 (poor) to 5 (great).'),
				notes: z.string().trim().max(400).optional()
			}),
			outputSchema: z.object({
				id: z.string(),
				date: z.string(),
				durationMinutes: z.number()
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ durationMinutes, date, bedTime, wakeTime, quality, notes }) => {
			const guard = requireScope(getAuth, 'plan');
			if (!guard.ok) return guard.errorResult;
			const { auth } = guard;

			const { activeDateStr } = resolveActiveDay(
				new Date(),
				auth.user.timezone,
				auth.user.wakeTime,
				auth.user.bedTime
			);
			const targetDate = date ?? activeDateStr;
			const windowErr = assertDateInWindow({
				targetDate,
				referenceDate: activeDateStr,
				minDelta: -7,
				maxDelta: 0,
				windowLabel: 'sleep log'
			});
			if (windowErr) return windowErr;

			const parsed = sleepLogSchema.safeParse({
				date: targetDate,
				durationMinutes,
				bedTime,
				wakeTime,
				quality,
				notes
			});

			if (!parsed.success) {
				return mcpError(
					`Validation error: ${formatZodIssues(parsed.error.issues, 'Invalid sleep log')}`
				);
			}

			const res = await upsertSleepLog(auth.user.id, auth.user.timezone, parsed.data);

			const timeNote = wakeTime ? ` (woke at ${wakeTime})` : bedTime ? ` (bed at ${bedTime})` : '';

			return {
				content: [
					{
						type: 'text',
						text: `Logged sleep for ${targetDate}: ${durationMinutes}m${timeNote}.`
					}
				],
				structuredContent: {
					id: res.id,
					date: targetDate,
					durationMinutes
				}
			};
		}
	);
}
