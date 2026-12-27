import { z } from 'zod';
import { completable, type McpServer } from '@modelcontextprotocol/server';
import { listActivitiesWithSummary } from '#lib/server/services/activity.service.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { hasScope } from './auth.js';

export function registerPrompts(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerEveningPlanningPrompt(server);
	registerFocusSessionPrompt(server, getAuth);
}

function registerEveningPlanningPrompt(server: McpServer): void {
	server.registerPrompt(
		'evening-planning',
		{
			title: 'Evening Planning',
			description:
				'Guides a structured evening review of unfinished items, backlog todos, and tomorrow capacity before scheduling.',
			argsSchema: z.object({
				constraint: z
					.string()
					.optional()
					.describe('Optional constraint for tomorrow (e.g. "light day", "free after 17:00").')
			})
		},
		({ constraint }) => {
			const constraintLine = constraint ? `\nUser constraint for tomorrow: "${constraint}".\n` : '';

			return {
				messages: [
					{
						role: 'user' as const,
						content: {
							type: 'text' as const,
							text: [
								'Help me plan tomorrow in TimeTrack.',
								constraintLine,
								'Follow these steps:',
								'1. Call `get_today_agenda`, `get_backlog`, and `get_tomorrow_plan`.',
								'2. Review any unfinished items from today and open backlog todos.',
								'3. Propose a realistic schedule for tomorrow that respects waking capacity, avoids time overlaps, and balances HIGH / MEDIUM / LOW focus.',
								'4. Present the proposed changes clearly and WAIT for my confirmation before calling `plan_item` or `reschedule_item`.'
							]
								.filter(Boolean)
								.join('\n')
						}
					}
				]
			};
		}
	);
}

function registerFocusSessionPrompt(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerPrompt(
		'focus-session',
		{
			title: 'Start Focus Session',
			description:
				'Prepares and starts a focused TimeTrack timer for an activity, with live autocompletion on activity names.',
			argsSchema: z.object({
				activity: completable(
					z.string().describe('Name of the TimeTrack activity to focus on.'),
					async (value) => {
						const auth = getAuth();
						if (!hasScope(auth, 'read')) return [];
						const list = await listActivitiesWithSummary(auth.user.id, auth.user.timezone);
						const needle = value.trim().toLowerCase();
						return list
							.filter((a) => a.archivedAt === null && a.name.toLowerCase().includes(needle))
							.map((a) => a.name);
					}
				),
				minutes: z
					.string()
					.optional()
					.describe('Optional Pomodoro duration in minutes (e.g. "25" or "50").')
			})
		},
		({ activity, minutes }) => {
			const pomoText = minutes ? ` with a ${minutes}-minute Pomodoro countdown` : '';
			return {
				messages: [
					{
						role: 'user' as const,
						content: {
							type: 'text' as const,
							text: [
								`I want to start a focus session on "${activity}"${pomoText}.`,
								'1. Call `search_items` to find the exact activity/todo UUID and check if there are open todos for it.',
								'2. Call `get_active_timers` to check if another timer is already running.',
								'3. If there is no conflict, call `start_timer` with the resolved `kind` and `targetId`, and summarize what I should focus on.'
							].join('\n')
						}
					}
				]
			};
		}
	);
}
