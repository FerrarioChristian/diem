import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/server';
import { db } from '#lib/server/db/index.js';
import { activities, activityTodos, dailyPlanItems } from '#lib/server/db/schema.js';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { createPlanItem, reschedulePlanItem } from '#lib/server/services/calendar.service.js';
import { rescheduleTodo } from '#lib/server/services/todo.service.js';
import { addDays, diffDays } from '#lib/utils/date.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { requireScope } from '../auth.js';

export function registerPlanningTools(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerPlanTomorrowItemTool(server, getAuth);
	registerRescheduleItemTool(server, getAuth);
}

function registerPlanTomorrowItemTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'plan_tomorrow_item',
		{
			title: 'Plan Tomorrow Item',
			description:
				'Adds a WORK_TARGET block (requires a real activityId from get_activities and plannedMinutes), EVENT, or PERSONAL item to tomorrow (or a date within 0..14 days from today). Never invent placeholder UUIDs.',
			inputSchema: z.object({
				itemType: z.enum(['WORK_TARGET', 'EVENT', 'PERSONAL']),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe(
						'Target date YYYY-MM-DD (defaults to tomorrow; allowed range: today..+14 days).'
					),
				title: z
					.string()
					.trim()
					.max(140)
					.optional()
					.describe('Title (required for EVENT and PERSONAL items).'),
				activityId: z
					.string()
					.uuid()
					.optional()
					.describe('Activity UUID (required for WORK_TARGET; call get_activities first).'),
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
				itemType: z.enum(['WORK_TARGET', 'EVENT', 'PERSONAL'])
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
			const delta = diffDays(activeDateStr, targetDate);
			if (delta < 0 || delta > 14) {
				return {
					isError: true,
					content: [
						{
							type: 'text',
							text: `Date "${targetDate}" is out of the allowed planning window (${activeDateStr} to +14 days).`
						}
					]
				};
			}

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
				return {
					isError: true,
					content: [
						{
							type: 'text',
							text: `Validation error: ${parsed.error.issues[0]?.message ?? 'Invalid plan item'}`
						}
					]
				};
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
								text: `Activity "${activityId ?? ''}" not found. Call get_activities first to resolve a real activityId (do not use placeholder UUIDs).`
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

function registerRescheduleItemTool(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerTool(
		'reschedule_item',
		{
			title: 'Reschedule Plan Item or Todo',
			description:
				'Moves an existing daily plan item or todo to a new date and/or start time, returning the previous schedule so changes can be undone. To find a TODO or PLAN_ITEM UUID, check get_backlog (unscheduled todos), get_today_agenda (today), and get_tomorrow_plan (items already scheduled for tomorrow).',
			inputSchema: z.object({
				kind: z.enum(['PLAN_ITEM', 'TODO']),
				id: z
					.string()
					.uuid()
					.describe(
						'UUID of the plan item or todo to reschedule (check get_backlog, get_today_agenda, and get_tomorrow_plan to locate it).'
					),
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe('New date in YYYY-MM-DD format.'),
				startTime: z
					.string()
					.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
					.optional()
					.describe('New start time in HH:MM 24h format.'),
				plannedMinutes: z
					.number()
					.int()
					.min(1)
					.max(720)
					.optional()
					.describe('Optional updated duration in minutes (PLAN_ITEM only).')
			}),
			outputSchema: z.object({
				kind: z.enum(['PLAN_ITEM', 'TODO']),
				id: z.string(),
				previousDate: z.string().optional(),
				previousTime: z.string().optional(),
				newDate: z.string().optional(),
				newTime: z.string().optional()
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

			if (kind === 'PLAN_ITEM') {
				const [existing] = await db
					.select({ date: dailyPlanItems.date, startTime: dailyPlanItems.startTime })
					.from(dailyPlanItems)
					.where(and(eq(dailyPlanItems.id, id), eq(dailyPlanItems.userId, auth.user.id)))
					.limit(1);

				if (!existing) {
					return {
						isError: true,
						content: [{ type: 'text', text: `Plan item "${id}" not found.` }]
					};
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

			const [existingTodo] = await db
				.select({
					plannedDate: activityTodos.plannedDate,
					preferredTime: activityTodos.preferredTime
				})
				.from(activityTodos)
				.where(and(eq(activityTodos.id, id), eq(activityTodos.userId, auth.user.id)))
				.limit(1);

			if (!existingTodo) {
				return {
					isError: true,
					content: [{ type: 'text', text: `Todo "${id}" not found.` }]
				};
			}

			await rescheduleTodo(
				auth.user.id,
				id,
				date !== undefined ? date : existingTodo.plannedDate,
				startTime !== undefined ? startTime : existingTodo.preferredTime
			);

			const structured = {
				kind,
				id,
				...(existingTodo.plannedDate !== null ? { previousDate: existingTodo.plannedDate } : {}),
				...(existingTodo.preferredTime !== null
					? { previousTime: existingTodo.preferredTime }
					: {}),
				...(date !== undefined
					? { newDate: date }
					: existingTodo.plannedDate !== null
						? { newDate: existingTodo.plannedDate }
						: {}),
				...(startTime !== undefined
					? { newTime: startTime }
					: existingTodo.preferredTime !== null
						? { newTime: existingTodo.preferredTime }
						: {})
			};

			return {
				content: [
					{
						type: 'text',
						text: `Rescheduled TODO ${id} (was ${existingTodo.plannedDate ?? 'unscheduled'}${existingTodo.preferredTime ? ` ${existingTodo.preferredTime}` : ''}).`
					}
				],
				structuredContent: structured
			};
		}
	);
}
