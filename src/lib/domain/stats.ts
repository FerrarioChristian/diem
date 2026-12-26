import {
	addDays,
	endOfMonth,
	getMonthYear,
	startOfIsoWeek,
	startOfMonth,
	toLocalDateString,
	zonedDateTimeToUtc
} from '#lib/utils/date.js';
import {
	clipSessionSecondsToRange,
	computeWallClockSecondsInRange,
	splitSessionByDay
} from './intervals.js';

export interface SessionWithCategory {
	id: string;
	activityId: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string | null;
	startAt: Date;
	endAt: Date | null;
}

export interface CategoryBreakdownItem {
	categoryId: string | null;
	categoryName: string;
	color: string;
	seconds: number;
	hours: number;
}

export interface DashboardStats {
	totalSecondsToday: number;
	rawSecondsToday: number;
	totalSecondsThisWeek: number;
	rawSecondsThisWeek: number;
	categoryBreakdown: CategoryBreakdownItem[];
}

export function computeDashboardStats(params: {
	sessions: SessionWithCategory[];
	timeZone: string;
	now?: Date;
}): DashboardStats {
	const { sessions, timeZone, now = new Date() } = params;
	const todayStr = toLocalDateString(now, timeZone);
	const tomorrowStr = addDays(todayStr, 1);
	const mondayStr = startOfIsoWeek(todayStr);
	const nextMondayStr = addDays(mondayStr, 7);

	const dayStartUtc = zonedDateTimeToUtc(todayStr, 0, 0, 0, timeZone);
	const dayEndUtc = zonedDateTimeToUtc(tomorrowStr, 0, 0, 0, timeZone);
	const weekStartUtc = zonedDateTimeToUtc(mondayStr, 0, 0, 0, timeZone);
	const weekEndUtc = zonedDateTimeToUtc(nextMondayStr, 0, 0, 0, timeZone);

	const totalSecondsToday = computeWallClockSecondsInRange(sessions, dayStartUtc, dayEndUtc, now);
	const totalSecondsThisWeek = computeWallClockSecondsInRange(
		sessions,
		weekStartUtc,
		weekEndUtc,
		now
	);

	let rawSecondsToday = 0;
	let rawSecondsThisWeek = 0;
	const byCategory = new Map<
		string,
		{ categoryId: string | null; categoryName: string; color: string; seconds: number }
	>();

	for (const session of sessions) {
		rawSecondsToday += clipSessionSecondsToRange(session, dayStartUtc, dayEndUtc, now);
		const weekSec = clipSessionSecondsToRange(session, weekStartUtc, weekEndUtc, now);
		if (weekSec > 0) {
			rawSecondsThisWeek += weekSec;
			const key = session.categoryId ?? '__uncategorized__';
			const existing = byCategory.get(key);
			if (existing) {
				existing.seconds += weekSec;
			} else {
				byCategory.set(key, {
					categoryId: session.categoryId,
					categoryName: session.categoryName ?? 'Uncategorized',
					color: session.categoryColor ?? 'slate',
					seconds: weekSec
				});
			}
		}
	}

	const categoryBreakdown: CategoryBreakdownItem[] = Array.from(byCategory.values())
		.map((item) => ({
			...item,
			hours: Math.round((item.seconds / 3600) * 100) / 100
		}))
		.sort((a, b) => b.seconds - a.seconds);

	return {
		totalSecondsToday,
		rawSecondsToday,
		totalSecondsThisWeek,
		rawSecondsThisWeek,
		categoryBreakdown
	};
}

export interface GoalProgressInput {
	period: 'WEEKLY' | 'MONTHLY';
	goalType: 'TARGET' | 'LIMIT';
	targetMinutes: number;
	categoryId: string | null;
	activityId: string | null;
}

export interface GoalProgressResult {
	currentSeconds: number;
	targetSeconds: number;
	progressPercent: number;
	isReached: boolean;
	isLimitExceeded: boolean;
}

export function computeGoalProgress(params: {
	goal: GoalProgressInput;
	sessions: Array<{
		activityId: string;
		categoryId: string | null;
		startAt: Date;
		endAt: Date | null;
	}>;
	timeZone: string;
	now?: Date;
}): GoalProgressResult {
	const { goal, sessions, timeZone, now = new Date() } = params;
	const todayStr = toLocalDateString(now, timeZone);

	let rangeStartStr: string;
	let rangeEndExclusiveStr: string;

	if (goal.period === 'WEEKLY') {
		rangeStartStr = startOfIsoWeek(todayStr);
		rangeEndExclusiveStr = addDays(rangeStartStr, 7);
	} else {
		const { year, month } = getMonthYear(todayStr);
		rangeStartStr = startOfMonth(year, month);
		rangeEndExclusiveStr = addDays(endOfMonth(year, month), 1);
	}

	const rangeStartUtc = zonedDateTimeToUtc(rangeStartStr, 0, 0, 0, timeZone);
	const rangeEndUtc = zonedDateTimeToUtc(rangeEndExclusiveStr, 0, 0, 0, timeZone);

	let currentSeconds = 0;
	for (const s of sessions) {
		if (goal.categoryId && s.categoryId !== goal.categoryId) continue;
		if (goal.activityId && s.activityId !== goal.activityId) continue;
		currentSeconds += clipSessionSecondsToRange(s, rangeStartUtc, rangeEndUtc, now);
	}

	const targetSeconds = Math.max(60, goal.targetMinutes * 60);
	const rawPercent = (currentSeconds / targetSeconds) * 100;
	const progressPercent = Math.min(100, Math.round(rawPercent * 10) / 10);

	return {
		currentSeconds,
		targetSeconds,
		progressPercent,
		isReached: goal.goalType === 'TARGET' && currentSeconds >= targetSeconds,
		isLimitExceeded: goal.goalType === 'LIMIT' && currentSeconds > targetSeconds
	};
}

export interface ActivityPeriodStats {
	totalSeconds: number;
	completedSessionCount: number;
	sessionAverageSeconds: number;
	activeDayCount: number;
	dailyAverageSeconds: number;
}

export interface DailyTrendPoint {
	date: string;
	label: string;
	seconds: number;
	hours: number;
}

export interface ActivityDetailStats {
	last7Days: ActivityPeriodStats;
	last30Days: ActivityPeriodStats;
	allTimeTotalSeconds: number;
	dailyTrend14Days: DailyTrendPoint[];
}

export function computeActivityDetailStats(params: {
	sessions: Array<{ startAt: Date; endAt: Date | null }>;
	timeZone: string;
	now?: Date;
	allTimeTotalSecondsOverride?: number;
}): ActivityDetailStats {
	const { sessions, timeZone, now = new Date(), allTimeTotalSecondsOverride } = params;
	const todayStr = toLocalDateString(now, timeZone);
	const tomorrowUtc = zonedDateTimeToUtc(addDays(todayStr, 1), 0, 0, 0, timeZone);
	const start7Str = addDays(todayStr, -6);
	const start30Str = addDays(todayStr, -29);
	const start14Str = addDays(todayStr, -13);

	const start7Utc = zonedDateTimeToUtc(start7Str, 0, 0, 0, timeZone);
	const start30Utc = zonedDateTimeToUtc(start30Str, 0, 0, 0, timeZone);

	const computeWindow = (windowStart: Date, windowStartDateStr: string): ActivityPeriodStats => {
		let totalSeconds = 0;
		let completedCount = 0;
		let completedSecondsSum = 0;
		const dailyTotals = new Map<string, number>();

		for (const s of sessions) {
			const clipped = clipSessionSecondsToRange(s, windowStart, tomorrowUtc, now);
			if (clipped <= 0) continue;

			totalSeconds += clipped;
			if (s.endAt !== null) {
				completedCount++;
				completedSecondsSum += clipped;
			}

			for (const slice of splitSessionByDay(s, timeZone, now)) {
				if (slice.date >= windowStartDateStr && slice.date <= todayStr) {
					dailyTotals.set(slice.date, (dailyTotals.get(slice.date) ?? 0) + slice.seconds);
				}
			}
		}

		const activeDayCount = dailyTotals.size;
		return {
			totalSeconds,
			completedSessionCount: completedCount,
			sessionAverageSeconds:
				completedCount > 0 ? Math.round(completedSecondsSum / completedCount) : 0,
			activeDayCount,
			dailyAverageSeconds: activeDayCount > 0 ? Math.round(totalSeconds / activeDayCount) : 0
		};
	};

	let allTimeTotalSeconds = 0;
	const trendMap = new Map<string, number>();
	for (const s of sessions) {
		const end = s.endAt ?? now;
		const sec = Math.max(0, Math.floor((end.getTime() - s.startAt.getTime()) / 1000));
		allTimeTotalSeconds += sec;

		for (const slice of splitSessionByDay(s, timeZone, now)) {
			if (slice.date >= start14Str && slice.date <= todayStr) {
				trendMap.set(slice.date, (trendMap.get(slice.date) ?? 0) + slice.seconds);
			}
		}
	}

	const dailyTrend14Days: DailyTrendPoint[] = [];
	for (let i = 0; i < 14; i++) {
		const d = addDays(start14Str, i);
		const seconds = trendMap.get(d) ?? 0;
		dailyTrend14Days.push({
			date: d,
			label: d.slice(5), // MM-DD
			seconds,
			hours: Math.round((seconds / 3600) * 100) / 100
		});
	}

	return {
		last7Days: computeWindow(start7Utc, start7Str),
		last30Days: computeWindow(start30Utc, start30Str),
		allTimeTotalSeconds: allTimeTotalSecondsOverride ?? allTimeTotalSeconds,
		dailyTrend14Days
	};
}

export type FocusQualityRating = 1 | 2 | 3;

export interface SessionQualityLevelItem {
	rating: FocusQualityRating;
	seconds: number;
	sessionCount: number;
	percent: number;
}

export interface SessionQualitySummary {
	ratedSessionsCount: number;
	totalSessionsCount: number;
	ratedSeconds: number;
	deepFocusPercent: number;
	averageScore: number | null;
	levels: SessionQualityLevelItem[];
}

/**
 * Aggregates optional 1–3 session focus quality ratings across a set of clipped sessions.
 * Duration-weighted percentages and average score give accurate weight to longer focus blocks.
 */
export function computeSessionQualitySummary(
	entries: Array<{ seconds: number; focusQuality: number | null }>
): SessionQualitySummary {
	const totals: Record<FocusQualityRating, { seconds: number; count: number }> = {
		3: { seconds: 0, count: 0 },
		2: { seconds: 0, count: 0 },
		1: { seconds: 0, count: 0 }
	};

	let totalSessionsCount = 0;
	let ratedSessionsCount = 0;
	let ratedSeconds = 0;
	let weightedSum = 0;

	for (const e of entries) {
		if (e.seconds <= 0) continue;
		totalSessionsCount += 1;
		if (e.focusQuality === 1 || e.focusQuality === 2 || e.focusQuality === 3) {
			ratedSessionsCount += 1;
			ratedSeconds += e.seconds;
			weightedSum += e.focusQuality * e.seconds;
			totals[e.focusQuality].seconds += e.seconds;
			totals[e.focusQuality].count += 1;
		}
	}

	const denom = Math.max(1, ratedSeconds);
	const levels: SessionQualityLevelItem[] = ([3, 2, 1] as FocusQualityRating[]).map((rating) => ({
		rating,
		seconds: totals[rating].seconds,
		sessionCount: totals[rating].count,
		percent: ratedSeconds > 0 ? Math.round((totals[rating].seconds / denom) * 100) : 0
	}));

	return {
		ratedSessionsCount,
		totalSessionsCount,
		ratedSeconds,
		deepFocusPercent: ratedSeconds > 0 ? Math.round((totals[3].seconds / denom) * 100) : 0,
		averageScore: ratedSeconds > 0 ? Math.round((weightedSum / ratedSeconds) * 100) / 100 : null,
		levels
	};
}
