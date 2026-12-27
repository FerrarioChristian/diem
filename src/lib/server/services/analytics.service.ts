import { and, eq, gte, isNull, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodos,
	categories,
	dailyPlanItems,
	type FocusLevel,
	type TodoStatus
} from '#lib/server/db/schema.js';
import type { SessionUser } from '#lib/server/auth/session.js';
import {
	clipSessionSecondsToRange,
	computeWallClockSecondsInRange
} from '#lib/domain/intervals.js';
import {
	computeSessionQualitySummary,
	type CategoryBreakdownItem,
	type SessionQualitySummary
} from '#lib/domain/stats.js';
import { addDays, startOfIsoWeek, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';
import { getRoutinesPageData, type RoutineStatsView } from './routine.service.js';
import { getSleepSummary, type SleepSummary } from './sleep.service.js';
import { listRoutineTimeEntriesInRange } from './time-entries.service.js';
import type { HeatmapCompletionInput } from '#lib/domain/heatmap.js';

export type StatsPeriod = 'today' | 'week' | 'month' | 'custom';

export interface FocusBreakdownItem {
	level: FocusLevel;
	seconds: number;
	hours: number;
	percent: number;
}

export interface TopActivityStat {
	id: string;
	kind: 'ACTIVITY' | 'ROUTINE';
	name: string;
	categoryName: string | null;
	categoryColor: string;
	focusLevel: FocusLevel;
	seconds: number;
	sessionCount: number;
	avgQuality: number | null;
}

export interface TopTodoStat {
	id: string;
	title: string;
	activityId: string;
	activityName: string;
	status: TodoStatus;
	seconds: number;
}

export interface StatisticsPageData {
	period: StatsPeriod;
	rangeStartStr: string;
	rangeEndStr: string;
	todayStr: string;
	sleepTargetMinutes: number;
	wallClockSeconds: number;
	rawAttributedSeconds: number;
	multitaskedBonusSeconds: number;
	categoryBreakdown: CategoryBreakdownItem[];
	focusBreakdown: FocusBreakdownItem[];
	qualitySummary: SessionQualitySummary;
	topActivities: TopActivityStat[];
	topTodos: TopTodoStat[];
	routineStats: RoutineStatsView;
	heatmapRawCompletions: HeatmapCompletionInput[];
	heatmapRoutines: Array<{ id: string; name: string; sessionGroup: string }>;
	sleep: SleepSummary;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function getStatisticsPageData(
	user: SessionUser,
	period: StatsPeriod,
	customRange?: { from?: string | null; to?: string | null }
): Promise<StatisticsPageData> {
	const now = new Date();
	const todayStr = toLocalDateString(now, user.timezone);

	let rangeStartStr: string;
	let rangeEndStr: string = todayStr;
	if (
		period === 'custom' &&
		customRange?.from &&
		customRange?.to &&
		ISO_DATE_RE.test(customRange.from) &&
		ISO_DATE_RE.test(customRange.to)
	) {
		if (customRange.from <= customRange.to) {
			rangeStartStr = customRange.from;
			rangeEndStr = customRange.to;
		} else {
			rangeStartStr = customRange.to;
			rangeEndStr = customRange.from;
		}
	} else if (period === 'today') {
		rangeStartStr = todayStr;
	} else if (period === 'month') {
		rangeStartStr = addDays(todayStr, -29);
	} else {
		rangeStartStr = startOfIsoWeek(todayStr);
	}

	const rangeStartUtc = zonedDateTimeToUtc(rangeStartStr, 0, 0, 0, user.timezone);
	const rangeEndUtc = zonedDateTimeToUtc(addDays(rangeEndStr, 1), 0, 0, 0, user.timezone);

	const planCategories = alias(categories, 'plan_categories');

	const [sessionRows, routineEntries, routinesData, sleep] = await Promise.all([
		db
			.select({
				id: activitySessions.id,
				activityId: activitySessions.activityId,
				activityName: activities.name,
				activityFocus: activities.focusLevel,
				categoryId: activities.categoryId,
				categoryName: categories.name,
				categoryColor: categories.color,
				planItemId: activitySessions.planItemId,
				planTitle: dailyPlanItems.title,
				planType: dailyPlanItems.itemType,
				planCategoryId: dailyPlanItems.categoryId,
				planCategoryName: planCategories.name,
				planCategoryColor: planCategories.color,
				todoId: activitySessions.todoId,
				todoTitle: activityTodos.title,
				todoStatus: activityTodos.status,
				todoFocusOverride: activityTodos.focusLevelOverride,
				focusQuality: activitySessions.focusQuality,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt
			})
			.from(activitySessions)
			.leftJoin(activities, eq(activitySessions.activityId, activities.id))
			.leftJoin(categories, eq(activities.categoryId, categories.id))
			.leftJoin(dailyPlanItems, eq(activitySessions.planItemId, dailyPlanItems.id))
			.leftJoin(planCategories, eq(dailyPlanItems.categoryId, planCategories.id))
			.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
			.where(
				and(
					eq(activitySessions.userId, user.id),
					lt(activitySessions.startAt, rangeEndUtc),
					or(isNull(activitySessions.endAt), gte(activitySessions.endAt, rangeStartUtc))
				)
			),
		listRoutineTimeEntriesInRange(user.id, rangeStartUtc, rangeEndUtc),
		getRoutinesPageData(user.id, user.timezone, { includeArchived: true }),
		getSleepSummary(user.id, user.timezone, todayStr, {
			startStr: rangeStartStr,
			endStr: rangeEndStr
		})
	]);

	const wallClockSeconds = computeWallClockSecondsInRange(
		[...sessionRows, ...routineEntries],
		rangeStartUtc,
		rangeEndUtc,
		now
	);

	let rawAttributedSeconds = 0;
	const byCategory = new Map<
		string,
		{ categoryId: string | null; categoryName: string; color: string; seconds: number }
	>();
	const byFocus: Record<FocusLevel, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
	const byItem = new Map<string, TopActivityStat>();
	const itemQualityAcc = new Map<string, { weightedSum: number; ratedSeconds: number }>();
	const qualityEntries: Array<{ seconds: number; focusQuality: number | null }> = [];
	const byTodo = new Map<string, TopTodoStat>();

	for (const s of sessionRows) {
		const sec = clipSessionSecondsToRange(s, rangeStartUtc, rangeEndUtc, now);
		if (sec <= 0) continue;

		qualityEntries.push({ seconds: sec, focusQuality: s.focusQuality });

		const effCategoryId = s.categoryId ?? s.planCategoryId ?? null;
		const effCategoryName = s.categoryName ?? s.planCategoryName ?? null;
		const effCategoryColor = s.categoryColor ?? s.planCategoryColor ?? 'slate';
		const effFocus: FocusLevel =
			s.todoFocusOverride ?? s.activityFocus ?? (s.planType === 'WORK_TARGET' ? 'HIGH' : 'MEDIUM');

		rawAttributedSeconds += sec;
		byFocus[effFocus] += sec;

		const catKey = effCategoryId ?? '__uncategorized__';
		const catEntry = byCategory.get(catKey);
		if (catEntry) {
			catEntry.seconds += sec;
		} else {
			byCategory.set(catKey, {
				categoryId: effCategoryId,
				categoryName: effCategoryName ?? 'Uncategorized',
				color: effCategoryColor,
				seconds: sec
			});
		}

		if (s.activityId && s.activityName) {
			const itemKey = `act:${s.activityId}`;
			const actEntry = byItem.get(itemKey);
			if (actEntry) {
				actEntry.seconds += sec;
				actEntry.sessionCount += 1;
			} else {
				byItem.set(itemKey, {
					id: s.activityId,
					kind: 'ACTIVITY',
					name: s.activityName,
					categoryName: effCategoryName,
					categoryColor: effCategoryColor,
					focusLevel: effFocus,
					seconds: sec,
					sessionCount: 1,
					avgQuality: null
				});
			}

			if (s.focusQuality === 1 || s.focusQuality === 2 || s.focusQuality === 3) {
				const qAcc = itemQualityAcc.get(itemKey);
				if (qAcc) {
					qAcc.weightedSum += s.focusQuality * sec;
					qAcc.ratedSeconds += sec;
				} else {
					itemQualityAcc.set(itemKey, {
						weightedSum: s.focusQuality * sec,
						ratedSeconds: sec
					});
				}
			}

			if (s.todoId && s.todoTitle) {
				const todoEntry = byTodo.get(s.todoId);
				if (todoEntry) {
					todoEntry.seconds += sec;
				} else {
					byTodo.set(s.todoId, {
						id: s.todoId,
						title: s.todoTitle,
						activityId: s.activityId,
						activityName: s.activityName,
						status: s.todoStatus ?? 'OPEN',
						seconds: sec
					});
				}
			}
		}
	}

	// Include all routine completions (with resolved category & focus) as first-class tracked time
	for (const r of routineEntries) {
		const sec = clipSessionSecondsToRange(r, rangeStartUtc, rangeEndUtc, now);
		if (sec <= 0) continue;

		rawAttributedSeconds += sec;
		byFocus[r.focusLevel] += sec;

		const catKey = r.categoryId ?? '__uncategorized__';
		const catEntry = byCategory.get(catKey);
		if (catEntry) {
			catEntry.seconds += sec;
		} else {
			byCategory.set(catKey, {
				categoryId: r.categoryId,
				categoryName: r.categoryName ?? 'Uncategorized',
				color: r.categoryColor,
				seconds: sec
			});
		}

		const itemKey = `rt:${r.routineId}`;
		const rtEntry = byItem.get(itemKey);
		if (rtEntry) {
			rtEntry.seconds += sec;
			rtEntry.sessionCount += 1;
		} else {
			byItem.set(itemKey, {
				id: r.routineId,
				kind: 'ROUTINE',
				name: r.routineName,
				categoryName: r.categoryName,
				categoryColor: r.categoryColor,
				focusLevel: r.focusLevel,
				seconds: sec,
				sessionCount: 1,
				avgQuality: null
			});
		}
	}

	const categoryBreakdown: CategoryBreakdownItem[] = Array.from(byCategory.values())
		.map((item) => ({
			...item,
			hours: Math.round((item.seconds / 3600) * 100) / 100
		}))
		.sort((a, b) => b.seconds - a.seconds);

	const focusTotal = Math.max(1, byFocus.HIGH + byFocus.MEDIUM + byFocus.LOW);
	const focusBreakdown: FocusBreakdownItem[] = (['HIGH', 'MEDIUM', 'LOW'] as FocusLevel[]).map(
		(level) => ({
			level,
			seconds: byFocus[level],
			hours: Math.round((byFocus[level] / 3600) * 100) / 100,
			percent: rawAttributedSeconds > 0 ? Math.round((byFocus[level] / focusTotal) * 100) : 0
		})
	);

	for (const [key, acc] of itemQualityAcc.entries()) {
		const item = byItem.get(key);
		if (item && acc.ratedSeconds > 0) {
			item.avgQuality = Math.round((acc.weightedSum / acc.ratedSeconds) * 100) / 100;
		}
	}

	const qualitySummary = computeSessionQualitySummary(qualityEntries);

	const completionsInRangeCount = routinesData.heatmapRawCompletions.filter(
		(c) => c.completedDate >= rangeStartStr && c.completedDate <= rangeEndStr
	).length;

	return {
		period,
		rangeStartStr,
		rangeEndStr,
		todayStr,
		sleepTargetMinutes: user.sleepTargetMinutes,
		wallClockSeconds,
		rawAttributedSeconds,
		multitaskedBonusSeconds: Math.max(0, rawAttributedSeconds - wallClockSeconds),
		categoryBreakdown,
		focusBreakdown,
		qualitySummary,
		topActivities: Array.from(byItem.values())
			.sort((a, b) => b.seconds - a.seconds)
			.slice(0, 12),
		topTodos: Array.from(byTodo.values())
			.sort((a, b) => b.seconds - a.seconds)
			.slice(0, 10),
		routineStats: {
			...routinesData.stats,
			completedThisWeekCount: completionsInRangeCount
		},
		heatmapRawCompletions: routinesData.heatmapRawCompletions,
		heatmapRoutines: [...routinesData.routines, ...routinesData.archivedRoutines].map((r) => ({
			id: r.id,
			name: r.name,
			sessionGroup: r.sessionGroup
		})),
		sleep
	};
}
