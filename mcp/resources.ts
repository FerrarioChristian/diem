import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/server';
import {
	getActivityDetails,
	listActivitiesWithSummary
} from '#lib/server/services/activity.service.js';
import { getTodayCommandCenter } from '#lib/server/services/today.service.js';
import { getTomorrowPlannerData } from '#lib/server/services/tomorrow.service.js';
import type { ValidatedApiToken } from '#lib/server/services/api-token.service.js';
import { isValidUuid } from '#lib/schemas/common.js';
import { hasScope } from './auth.js';

function assertReadScope(getAuth: () => ValidatedApiToken): ValidatedApiToken {
	const auth = getAuth();
	if (!hasScope(auth, 'read')) {
		throw new Error('Forbidden: token lacks the "read" scope.');
	}
	return auth;
}

export function registerResources(server: McpServer, getAuth: () => ValidatedApiToken): void {
	registerTodayBudgetResource(server, getAuth);
	registerTomorrowPlanResource(server, getAuth);
	registerActivityTemplateResource(server, getAuth);
}

function registerTodayBudgetResource(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerResource(
		'today-budget',
		'timetrack://today/budget',
		{
			title: 'Today Time Budget',
			description:
				'Current active day schedule, waking budget, planned load, tracked time, and remaining free buffer in JSON.',
			mimeType: 'application/json'
		},
		async (uri) => {
			const auth = assertReadScope(getAuth);
			const data = await getTodayCommandCenter(auth.user);

			const payload = {
				activeDateStr: data.dayCycle.activeDateStr,
				currentTimeHHMM: data.currentTimeHHMM,
				schedule: data.schedule,
				budget: {
					wakingBudgetMinutes: data.budget.wakingBudgetMinutes,
					wakingElapsedMinutes: data.budget.wakingElapsedMinutes,
					wakingRemainingMinutes: data.budget.wakingRemainingMinutes,
					plannedTotalMinutes: data.budget.plannedTotalMinutes,
					plannedRemainingMinutes: data.budget.plannedRemainingMinutes,
					trackedWallClockMinutes: data.budget.trackedWallClockMinutes,
					remainingFreeMinutes: data.budget.remainingFreeMinutes,
					completedItemCount: data.budget.completedItemCount,
					totalItemCount: data.budget.totalItemCount
				}
			};

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			};
		}
	);
}

function registerTomorrowPlanResource(server: McpServer, getAuth: () => ValidatedApiToken): void {
	server.registerResource(
		'tomorrow-plan',
		'timetrack://tomorrow/plan',
		{
			title: 'Tomorrow Plan Snapshot',
			description: "Tomorrow's planned blocks, flexible items, and capacity status in JSON.",
			mimeType: 'application/json'
		},
		async (uri) => {
			const auth = assertReadScope(getAuth);
			const data = await getTomorrowPlannerData(auth.user);

			const payload = {
				tomorrowStr: data.tomorrowStr,
				budget: data.budget,
				scheduledItems: data.scheduledItems.map((i) => ({
					id: i.routineId ?? i.todoId ?? i.planItemId ?? i.id.replace(/^(routine|todo|plan):/, ''),
					kind: i.kind,
					planCategory: i.planCategory,
					title: i.title,
					time: i.time,
					focusLevel: i.focusLevel,
					estimatedMinutes: i.estimatedMinutes,
					overlappingWith: i.overlappingWith
				})),
				flexibleItems: data.flexibleItems.map((i) => ({
					id: i.routineId ?? i.todoId ?? i.planItemId ?? i.id.replace(/^(routine|todo|plan):/, ''),
					kind: i.kind,
					planCategory: i.planCategory,
					title: i.title,
					timeSlot: i.timeSlot,
					focusLevel: i.focusLevel,
					estimatedMinutes: i.estimatedMinutes
				}))
			};

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			};
		}
	);
}

function registerActivityTemplateResource(
	server: McpServer,
	getAuth: () => ValidatedApiToken
): void {
	const template = new ResourceTemplate('timetrack://activity/{activityId}', {
		list: async () => {
			const auth = getAuth();
			if (!hasScope(auth, 'read')) return { resources: [] };
			const list = await listActivitiesWithSummary(auth.user.id, auth.user.timezone);
			return {
				resources: list
					.filter((a) => a.archivedAt === null)
					.map((a) => ({
						uri: `timetrack://activity/${a.id}`,
						name: a.name,
						description: `${a.categoryName ?? 'Uncategorized'} · ${a.focusLevel} focus · ${a.openTodoCount} open todos`,
						mimeType: 'application/json'
					}))
			};
		},
		complete: {
			activityId: async (value) => {
				const auth = getAuth();
				if (!hasScope(auth, 'read')) return [];
				const list = await listActivitiesWithSummary(auth.user.id, auth.user.timezone);
				return list.filter((a) => a.archivedAt === null && a.id.startsWith(value)).map((a) => a.id);
			}
		}
	});

	server.registerResource(
		'activity-detail',
		template,
		{
			title: 'Activity Detail',
			description:
				'Detailed view of a single TimeTrack activity including open todos and recent sessions.',
			mimeType: 'application/json'
		},
		async (uri, variables) => {
			const auth = assertReadScope(getAuth);
			const activityId = Array.isArray(variables.activityId)
				? variables.activityId[0]
				: variables.activityId;

			if (!activityId || !isValidUuid(activityId)) {
				throw new Error('Invalid activityId in URI.');
			}

			const detail = await getActivityDetails(auth.user.id, activityId, auth.user.timezone);
			if (!detail) {
				throw new Error(`Activity "${activityId}" not found.`);
			}

			const payload = {
				id: detail.id,
				name: detail.name,
				description: detail.description,
				categoryName: detail.categoryName,
				focusLevel: detail.focusLevel,
				defaultEstimatedMinutes: detail.defaultEstimatedMinutes,
				isFavorite: detail.isFavorite,
				activeSessionStartAt: detail.activeSessionStartAt,
				stats: detail.stats,
				openTodos: detail.todos
					.filter((t) => t.status !== 'DONE')
					.map((t) => ({
						id: t.id,
						title: t.title,
						status: t.status,
						estimatedMinutes: t.estimatedMinutes,
						plannedDate: t.plannedDate,
						timeSlot: t.timeSlot
					})),
				recentSessions: detail.sessions.slice(0, 10).map((s) => ({
					id: s.id,
					startAt: s.startAt,
					endAt: s.endAt,
					durationMinutes: Math.round(s.durationSeconds / 60),
					todoTitle: s.todoTitle,
					notes: s.notes
				}))
			};

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			};
		}
	);
}
