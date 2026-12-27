import { beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

const ISOLATED_DB_URL =
	process.env.TEST_DATABASE_URL ||
	'postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval';

process.env.DATABASE_URL = ISOLATED_DB_URL;

import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodoChecklistItems,
	activityTodos,
	categories,
	dailyPlanItems,
	goals,
	routineCompletions,
	routines,
	sleepLogs,
	users
} from '#lib/server/db/schema.js';
import { DEMO_USERNAME, ensureDemoUserSeeded } from '#lib/server/services/demo-seeder.service.js';
import { getActivityDetails } from '#lib/server/services/activity.service.js';
import { getStatisticsPageData } from '#lib/server/services/analytics.service.js';
import { getRoutineDetails, getRoutinesPageData } from '#lib/server/services/routine.service.js';
import { getTodayCommandCenter } from '#lib/server/services/today.service.js';
import { addDays, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';

async function snapshotDemoCounts(userId: string) {
	const todoIdsSubquery = db
		.select({ id: activityTodos.id })
		.from(activityTodos)
		.where(eq(activityTodos.userId, userId));

	const [
		[catCount],
		[actCount],
		[goalCount],
		[todoCount],
		[checklistCount],
		[sessionCount],
		[routineCount],
		[completionCount],
		[planCount],
		[sleepCount]
	] = await Promise.all([
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(categories)
			.where(eq(categories.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(activities)
			.where(eq(activities.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(goals)
			.where(eq(goals.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(activityTodos)
			.where(eq(activityTodos.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(activityTodoChecklistItems)
			.where(inArray(activityTodoChecklistItems.todoId, todoIdsSubquery)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(activitySessions)
			.where(eq(activitySessions.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(routines)
			.where(eq(routines.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(routineCompletions)
			.where(eq(routineCompletions.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(dailyPlanItems)
			.where(eq(dailyPlanItems.userId, userId)),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(sleepLogs)
			.where(eq(sleepLogs.userId, userId))
	]);

	return {
		categories: catCount.count,
		activities: actCount.count,
		goals: goalCount.count,
		todos: todoCount.count,
		todoChecklists: checklistCount.count,
		sessions: sessionCount.count,
		routines: routineCount.count,
		routineCompletions: completionCount.count,
		planItems: planCount.count,
		sleepLogs: sleepCount.count
	};
}

describe('Demo seeder Wave 3 enrichment & idempotency', () => {
	beforeAll(async () => {
		await migrate(db, { migrationsFolder: './drizzle' });
	});

	test('seeds all Wave 3 features on a fresh @demo account and is 100% idempotent', async () => {
		// Start from a clean @demo slate in the isolated test DB
		await db.delete(users).where(eq(users.username, DEMO_USERNAME));

		const demoUser = await ensureDemoUserSeeded();
		const countsAfterFirst = await snapshotDemoCounts(demoUser.id);

		// Second run must be a strict no-op across every table
		await ensureDemoUserSeeded();
		const countsAfterSecond = await snapshotDemoCounts(demoUser.id);
		expect(countsAfterSecond).toEqual(countsAfterFirst);

		// 1. Core @demo entities relied on by MCP tests & eval cases are intact
		const userActivities = await db
			.select()
			.from(activities)
			.where(eq(activities.userId, demoUser.id));
		const activityNames = new Set(userActivities.map((a) => a.name));
		for (const expected of [
			'TimeTrack App',
			'Home-Lab & DevOps',
			'Systems & Reading List',
			'Workout & Mobility',
			'Cooking & Chores',
			'Podcasts & YouTube'
		]) {
			expect(activityNames.has(expected)).toBe(true);
		}

		const userTodos = await db
			.select()
			.from(activityTodos)
			.where(eq(activityTodos.userId, demoUser.id));
		const todoTitles = new Set(userTodos.map((t) => t.title));
		for (const expected of [
			'Implement daily sleep & focus budget card',
			'Add Italian locale messages (it.json)',
			'Verify automated PostgreSQL nightly dumps',
			'Read chapter 5 of Designing Data-Intensive Applications'
		]) {
			expect(todoTitles.has(expected)).toBe(true);
		}

		// 2. Wave 3 Todos: HIGH & LOW priorities, unplanned deadlines card on Today, micro-checklists
		expect(userTodos.some((t) => t.priority === 'HIGH')).toBe(true);
		expect(userTodos.some((t) => t.priority === 'LOW')).toBe(true);

		const todayData = await getTodayCommandCenter(demoUser);
		expect(todayData.dueSoonUnplannedTodos.length).toBeGreaterThanOrEqual(2);
		const todayStr = todayData.todayStr;
		expect(
			todayData.dueSoonUnplannedTodos.some((t) => t.dueDate !== null && t.dueDate < todayStr)
		).toBe(true);
		expect(todayData.dueSoonUnplannedTodos.some((t) => t.dueDate === todayStr)).toBe(true);

		const checklistRows = await db
			.select()
			.from(activityTodoChecklistItems)
			.where(
				inArray(
					activityTodoChecklistItems.todoId,
					userTodos.map((t) => t.id)
				)
			);
		expect(checklistRows.some((c) => c.completed)).toBe(true);
		expect(checklistRows.some((c) => !c.completed)).toBe(true);

		// 3. Wave 3 Routines: MONTHLY_DATE + archived routine with preserved historical completions
		const routinesData = await getRoutinesPageData(demoUser.id, demoUser.timezone, {
			includeArchived: true
		});
		const activeRoutineNames = new Set(routinesData.routines.map((r) => r.name));
		expect(activeRoutineNames.has('Process Daily Emails')).toBe(true);
		expect(activeRoutineNames.has('Cook & Eat Dinner')).toBe(true);

		const monthlyRoutine = routinesData.routines.find((r) => r.recurrenceType === 'MONTHLY_DATE');
		expect(monthlyRoutine).toBeDefined();
		expect(monthlyRoutine?.targetDayOfMonth).toBeGreaterThanOrEqual(1);
		expect(monthlyRoutine?.targetDayOfMonth).toBeLessThanOrEqual(31);

		expect(routinesData.archivedRoutines.length).toBeGreaterThanOrEqual(1);
		const archivedRoutine = routinesData.archivedRoutines[0];
		const archivedCompletions = await db
			.select()
			.from(routineCompletions)
			.where(eq(routineCompletions.routineId, archivedRoutine.id));
		expect(archivedCompletions.length).toBeGreaterThanOrEqual(5);

		// 4. Wave 3 Session Focus Quality across last 30 days -> SessionQualityCard & /stats avgQuality
		const thirtyDaysAgoUtc = zonedDateTimeToUtc(
			addDays(toLocalDateString(new Date(), demoUser.timezone), -30),
			0,
			0,
			0,
			demoUser.timezone
		);
		const recentClosedSessions = await db
			.select({ focusQuality: activitySessions.focusQuality })
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, demoUser.id),
					isNotNull(activitySessions.endAt),
					gte(activitySessions.startAt, thirtyDaysAgoUtc)
				)
			);
		const distinctQualities = new Set(
			recentClosedSessions.map((s) => s.focusQuality).filter((q): q is number => q !== null)
		);
		expect(distinctQualities.has(1)).toBe(true);
		expect(distinctQualities.has(2)).toBe(true);
		expect(distinctQualities.has(3)).toBe(true);

		const monthStats = await getStatisticsPageData(demoUser, 'month');
		expect(monthStats.qualitySummary.ratedSessionsCount).toBeGreaterThanOrEqual(10);
		expect(monthStats.qualitySummary.deepFocusPercent).toBeGreaterThan(0);
		expect(monthStats.topActivities.some((a) => a.avgQuality !== null)).toBe(true);

		// 5. Wave 3 DurationCalibrationHint triggered on both an Activity and a Routine
		const workoutAct = userActivities.find((a) => a.name === 'Workout & Mobility');
		expect(workoutAct).toBeDefined();
		const workoutDetails = await getActivityDetails(demoUser.id, workoutAct!.id, demoUser.timezone);
		expect(workoutDetails?.calibration?.shouldSuggest).toBe(true);
		expect(workoutDetails?.calibration?.suggestedMinutes).not.toBe(
			workoutDetails?.defaultEstimatedMinutes
		);

		const bathroomRoutine = routinesData.routines.find((r) => r.name === 'Clean Bathroom (Core)');
		expect(bathroomRoutine).toBeDefined();
		const bathroomDetails = await getRoutineDetails(
			demoUser.id,
			bathroomRoutine!.id,
			demoUser.timezone
		);
		expect(bathroomDetails?.stats.calibration?.shouldSuggest).toBe(true);
		expect(bathroomDetails?.stats.calibration?.suggestedMinutes).not.toBe(
			bathroomDetails?.routine.estimatedMinutes
		);
	});
});
