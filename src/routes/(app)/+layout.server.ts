import { redirect } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';
import { SIDEBAR_COOKIE_NAME } from '#lib/components/ui/sidebar/constants.js';
import { listActiveSessions } from '#lib/server/services/session.service.js';
import { listActiveRoutineTimers } from '#lib/server/services/routine-timer.service.js';
import { getUserAiSettingsView } from '#lib/server/services/ai-settings.service.js';
import { db } from '#lib/server/db/index.js';
import { activities, categories, routines } from '#lib/server/db/schema.js';
import { evaluateRoutine } from '#lib/domain/recurrence.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	if (!locals.user) {
		throw redirect(303, '/login');
	}

	const sidebarCookie = cookies.get(SIDEBAR_COOKIE_NAME);
	const sidebarOpen = sidebarCookie === undefined ? true : sidebarCookie === 'true';

	const [activeSessions, activeRoutineTimers, userRoutines, quickJumpActivities, aiSettings] =
		await Promise.all([
			listActiveSessions(locals.user.id),
			listActiveRoutineTimers(locals.user.id),
			db
				.select({
					id: routines.id,
					name: routines.name,
					categoryName: categories.name,
					categoryIcon: categories.icon,
					recurrenceType: routines.recurrenceType,
					frequencyDays: routines.frequencyDays,
					targetDaysOfWeek: routines.targetDaysOfWeek,
					targetDayOfMonth: routines.targetDayOfMonth,
					lastCompletedDate: routines.lastCompletedDate,
					postponedUntil: routines.postponedUntil,
					skippedUntil: routines.skippedUntil,
					pulledToDate: routines.pulledToDate
				})
				.from(routines)
				.leftJoin(categories, eq(routines.categoryId, categories.id))
				.where(and(eq(routines.userId, locals.user.id), isNull(routines.archivedAt)))
				.orderBy(asc(routines.name)),
			db
				.select({
					id: activities.id,
					name: activities.name,
					focusLevel: activities.focusLevel,
					categoryId: activities.categoryId,
					categoryName: categories.name,
					categoryColor: categories.color,
					categoryIcon: categories.icon,
					defaultEstimatedMinutes: activities.defaultEstimatedMinutes,
					isFavorite: activities.isFavorite
				})
				.from(activities)
				.leftJoin(categories, eq(activities.categoryId, categories.id))
				.where(and(eq(activities.userId, locals.user.id), isNull(activities.archivedAt)))
				.orderBy(asc(activities.name)),
			getUserAiSettingsView(locals.user.id)
		]);

	const todayStr = resolveActiveDay(
		new Date(),
		locals.user.timezone,
		locals.user.wakeTime,
		locals.user.bedTime
	).activeDateStr;
	const dueRoutinesCount = userRoutines.filter(
		(r) => evaluateRoutine(r, todayStr).isDueOrOverdue
	).length;

	const quickJumpRoutines = userRoutines.map((r) => ({
		id: r.id,
		name: r.name,
		categoryName: r.categoryName,
		categoryIcon: r.categoryIcon
	}));

	return {
		user: locals.user,
		sidebarOpen,
		activeSessions,
		activeRoutineTimers,
		dueRoutinesCount,
		quickJumpActivities,
		quickJumpRoutines,
		aiSettings
	};
};
