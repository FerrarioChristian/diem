import { and, desc, eq, gte, isNull, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	categories,
	dailyPlanItems,
	goals,
	type GoalPeriod,
	type GoalType
} from '#lib/server/db/schema.js';
import { computeGoalProgress } from '#lib/domain/stats.js';
import {
	addDays,
	getMonthYear,
	startOfIsoWeek,
	startOfMonth,
	toLocalDateString,
	zonedDateTimeToUtc
} from '#lib/utils/date.js';
import { listRoutineTimeEntriesInRange } from './time-entries.service.js';

export interface GoalProgressView {
	id: string;
	period: GoalPeriod;
	goalType: GoalType;
	scope: 'global' | 'category' | 'activity';
	categoryId: string | null;
	activityId: string | null;
	targetName: string;
	color: string;
	targetMinutes: number;
	currentSeconds: number;
	targetSeconds: number;
	progressPercent: number;
	isReached: boolean;
	isLimitExceeded: boolean;
}

export async function listGoalsWithProgress(
	userId: string,
	timeZone: string
): Promise<GoalProgressView[]> {
	const now = new Date();
	const todayStr = toLocalDateString(now, timeZone);
	const { year, month } = getMonthYear(todayStr);
	const monthStartStr = startOfMonth(year, month);
	const weekStartStr = startOfIsoWeek(todayStr);
	const earliestStr = weekStartStr < monthStartStr ? weekStartStr : monthStartStr;
	// Fetch 1 day earlier so sessions crossing midnight into the period start are captured
	const fetchFromUtc = zonedDateTimeToUtc(addDays(earliestStr, -1), 0, 0, 0, timeZone);

	const activityCategories = alias(categories, 'activity_categories');

	const [goalRows, sessionRows, routineEntries] = await Promise.all([
		db
			.select({
				id: goals.id,
				period: goals.period,
				goalType: goals.goalType,
				targetMinutes: goals.targetMinutes,
				categoryId: goals.categoryId,
				activityId: goals.activityId,
				categoryName: categories.name,
				categoryColor: categories.color,
				activityName: activities.name,
				activityCategoryId: activities.categoryId,
				activityCategoryColor: activityCategories.color
			})
			.from(goals)
			.leftJoin(categories, eq(goals.categoryId, categories.id))
			.leftJoin(activities, eq(goals.activityId, activities.id))
			.leftJoin(activityCategories, eq(activities.categoryId, activityCategories.id))
			.where(eq(goals.userId, userId))
			.orderBy(desc(goals.createdAt)),
		db
			.select({
				activityId: activitySessions.activityId,
				categoryId: activities.categoryId,
				planCategoryId: dailyPlanItems.categoryId,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt
			})
			.from(activitySessions)
			.leftJoin(activities, eq(activitySessions.activityId, activities.id))
			.leftJoin(dailyPlanItems, eq(activitySessions.planItemId, dailyPlanItems.id))
			.where(
				and(
					eq(activitySessions.userId, userId),
					lt(activitySessions.startAt, new Date(now.getTime() + 60_000)),
					or(isNull(activitySessions.endAt), gte(activitySessions.endAt, fetchFromUtc))
				)
			),
		listRoutineTimeEntriesInRange(userId, fetchFromUtc, new Date(now.getTime() + 60_000))
	]);

	const unifiedSessions = [
		...sessionRows.map((s) => ({
			activityId: s.activityId ?? '',
			categoryId: s.categoryId ?? s.planCategoryId ?? null,
			startAt: s.startAt,
			endAt: s.endAt
		})),
		...routineEntries.map((r) => ({
			activityId: '',
			categoryId: r.categoryId,
			startAt: r.startAt,
			endAt: r.endAt
		}))
	];

	return goalRows.map((g) => {
		const progress = computeGoalProgress({
			goal: {
				period: g.period,
				goalType: g.goalType,
				targetMinutes: g.targetMinutes,
				categoryId: g.categoryId,
				activityId: g.activityId
			},
			sessions: unifiedSessions,
			timeZone,
			now
		});

		const scope: 'global' | 'category' | 'activity' = g.activityId
			? 'activity'
			: g.categoryId
				? 'category'
				: 'global';

		const targetName =
			scope === 'activity'
				? (g.activityName ?? 'Activity')
				: scope === 'category'
					? (g.categoryName ?? 'Category')
					: 'All Tracked Time';

		return {
			id: g.id,
			period: g.period,
			goalType: g.goalType,
			scope,
			categoryId: g.categoryId,
			activityId: g.activityId,
			targetName,
			color: g.categoryColor ?? g.activityCategoryColor ?? 'blue',
			targetMinutes: g.targetMinutes,
			...progress
		};
	});
}

async function verifyScopeOwnership(
	userId: string,
	scope: 'global' | 'category' | 'activity',
	categoryId: string | null | undefined,
	activityId: string | null | undefined
): Promise<{ ok: true; categoryId: string | null; activityId: string | null } | { ok: false }> {
	if (scope === 'global') {
		return { ok: true, categoryId: null, activityId: null };
	}

	if (scope === 'category' && categoryId) {
		const [cat] = await db
			.select({ id: categories.id })
			.from(categories)
			.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
			.limit(1);
		if (!cat) return { ok: false };
		return { ok: true, categoryId: cat.id, activityId: null };
	}

	if (scope === 'activity' && activityId) {
		const [act] = await db
			.select({ id: activities.id })
			.from(activities)
			.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
			.limit(1);
		if (!act) return { ok: false };
		return { ok: true, categoryId: null, activityId: act.id };
	}

	return { ok: false };
}

export async function createGoal(
	userId: string,
	input: {
		period: GoalPeriod;
		goalType: GoalType;
		scope: 'global' | 'category' | 'activity';
		categoryId?: string | null;
		activityId?: string | null;
		targetMinutes: number;
	}
): Promise<{ ok: true; id: string } | { ok: false; error: 'INVALID_SCOPE' }> {
	const verified = await verifyScopeOwnership(
		userId,
		input.scope,
		input.categoryId,
		input.activityId
	);
	if (!verified.ok) return { ok: false, error: 'INVALID_SCOPE' };

	const [created] = await db
		.insert(goals)
		.values({
			userId,
			period: input.period,
			goalType: input.goalType,
			categoryId: verified.categoryId,
			activityId: verified.activityId,
			targetMinutes: input.targetMinutes
		})
		.returning({ id: goals.id });

	return { ok: true, id: created.id };
}

export async function updateGoal(
	userId: string,
	goalId: string,
	input: {
		period: GoalPeriod;
		goalType: GoalType;
		scope: 'global' | 'category' | 'activity';
		categoryId?: string | null;
		activityId?: string | null;
		targetMinutes: number;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'INVALID_SCOPE' }> {
	const verified = await verifyScopeOwnership(
		userId,
		input.scope,
		input.categoryId,
		input.activityId
	);
	if (!verified.ok) return { ok: false, error: 'INVALID_SCOPE' };

	const updated = await db
		.update(goals)
		.set({
			period: input.period,
			goalType: input.goalType,
			categoryId: verified.categoryId,
			activityId: verified.activityId,
			targetMinutes: input.targetMinutes
		})
		.where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
		.returning({ id: goals.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function deleteGoal(
	userId: string,
	goalId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(goals)
		.where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
		.returning({ id: goals.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
