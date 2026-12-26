import { describe, expect, test } from 'bun:test';
import { formatClock, formatDeltaSeconds, formatDuration } from '../../src/lib/utils/duration.js';
import { splitSessionByDay } from '#lib/domain/intervals.js';
import {
	computeActivityDetailStats,
	computeDashboardStats,
	computeGoalProgress,
	computeSessionQualitySummary
} from '#lib/domain/stats.js';
import { zonedDateTimeToUtc } from '../../src/lib/utils/date.js';

describe('Duration formatters & midnight splitting', () => {
	test('formatClock handles durations over 24 hours without wrapping', () => {
		expect(formatClock(25 * 3600 + 5 * 60 + 9)).toBe('25:05:09');
		expect(formatDeltaSeconds(185)).toBe('+3m 05s');
		expect(formatDeltaSeconds(-45)).toBe('-45s');
		expect(formatDeltaSeconds(0)).toBe('0s');
		expect(formatDuration(3665)).toBe('1h 1m');
	});

	test('splitSessionByDay accurately splits a session crossing local midnight', () => {
		const tz = 'Europe/Rome';
		const startAt = zonedDateTimeToUtc('2026-11-24', 23, 0, 0, tz);
		const endAt = zonedDateTimeToUtc('2026-11-25', 1, 30, 0, tz);

		const slices = splitSessionByDay({ startAt, endAt }, tz);
		expect(slices).toEqual([
			{ date: '2026-11-24', seconds: 3600 },
			{ date: '2026-11-25', seconds: 5400 }
		]);
	});
});

describe('Dashboard, Goals & Activity Detail aggregations', () => {
	const tz = 'Europe/Rome';
	// Wednesday 2026-11-25 15:00 local
	const now = zonedDateTimeToUtc('2026-11-25', 15, 0, 0, tz);

	test('dashboard stats clips Sunday-night session into Monday week boundary', () => {
		const sundayNight = {
			id: 's1',
			activityId: 'a1',
			categoryId: 'c1',
			categoryName: 'Engineering',
			categoryColor: 'blue',
			// Sunday Nov 22 23:00 -> Monday Nov 23 02:00 (2h in current week!)
			startAt: zonedDateTimeToUtc('2026-11-22', 23, 0, 0, tz),
			endAt: zonedDateTimeToUtc('2026-11-23', 2, 0, 0, tz)
		};
		const activeToday = {
			id: 's2',
			activityId: 'a1',
			categoryId: 'c1',
			categoryName: 'Engineering',
			categoryColor: 'blue',
			// Today 14:00 -> active (1h until 15:00)
			startAt: zonedDateTimeToUtc('2026-11-25', 14, 0, 0, tz),
			endAt: null
		};

		const stats = computeDashboardStats({
			sessions: [sundayNight, activeToday],
			timeZone: tz,
			now
		});

		expect(stats.totalSecondsToday).toBe(3600);
		expect(stats.totalSecondsThisWeek).toBe(3 * 3600);
		expect(stats.categoryBreakdown).toHaveLength(1);
		expect(stats.categoryBreakdown[0].hours).toBe(3);
	});

	test('computeGoalProgress handles TARGET reached and LIMIT exceeded cleanly', () => {
		const sessions = [
			{
				activityId: 'a1',
				categoryId: 'c1',
				startAt: zonedDateTimeToUtc('2026-11-24', 10, 0, 0, tz),
				endAt: zonedDateTimeToUtc('2026-11-24', 13, 0, 0, tz) // 3h
			}
		];

		const targetRes = computeGoalProgress({
			goal: {
				period: 'WEEKLY',
				goalType: 'TARGET',
				targetMinutes: 120, // 2h
				categoryId: 'c1',
				activityId: null
			},
			sessions,
			timeZone: tz,
			now
		});
		expect(targetRes.isReached).toBe(true);
		expect(targetRes.isLimitExceeded).toBe(false);
		expect(targetRes.progressPercent).toBe(100);

		const limitRes = computeGoalProgress({
			goal: {
				period: 'WEEKLY',
				goalType: 'LIMIT',
				targetMinutes: 120, // 2h limit
				categoryId: 'c1',
				activityId: null
			},
			sessions,
			timeZone: tz,
			now
		});
		expect(limitRes.isReached).toBe(false);
		expect(limitRes.isLimitExceeded).toBe(true);
	});

	test('computeActivityDetailStats excludes active sessions from sessionAverage denominator', () => {
		const sessions = [
			{
				startAt: zonedDateTimeToUtc('2026-11-24', 10, 0, 0, tz),
				endAt: zonedDateTimeToUtc('2026-11-24', 12, 0, 0, tz) // 2h completed
			},
			{
				startAt: zonedDateTimeToUtc('2026-11-25', 14, 30, 0, tz),
				endAt: null // 30m active
			}
		];

		const stats = computeActivityDetailStats({ sessions, timeZone: tz, now });
		expect(stats.last7Days.completedSessionCount).toBe(1);
		expect(stats.last7Days.sessionAverageSeconds).toBe(7200); // 2h, NOT diluted by active session
		expect(stats.last7Days.totalSeconds).toBe(7200 + 1800);
		expect(stats.dailyTrend14Days).toHaveLength(14);
	});

	test('computeSessionQualitySummary computes duration-weighted percentages and average score', () => {
		const empty = computeSessionQualitySummary([
			{ seconds: 1800, focusQuality: null },
			{ seconds: 0, focusQuality: 3 }
		]);
		expect(empty.totalSessionsCount).toBe(1);
		expect(empty.ratedSessionsCount).toBe(0);
		expect(empty.averageScore).toBeNull();
		expect(empty.deepFocusPercent).toBe(0);

		const summary = computeSessionQualitySummary([
			{ seconds: 3600, focusQuality: 3 }, // 60m Deep focus
			{ seconds: 1800, focusQuality: 2 }, // 30m Steady
			{ seconds: 600, focusQuality: 1 }, // 10m Distracted
			{ seconds: 1200, focusQuality: null } // 20m Unrated (excluded from quality denominator)
		]);
		expect(summary.totalSessionsCount).toBe(4);
		expect(summary.ratedSessionsCount).toBe(3);
		expect(summary.ratedSeconds).toBe(6000);
		expect(summary.deepFocusPercent).toBe(60);
		// Weighted avg: (3*3600 + 2*1800 + 1*600) / 6000 = 15000 / 6000 = 2.5
		expect(summary.averageScore).toBe(2.5);
		expect(summary.levels.map((l) => [l.rating, l.percent, l.sessionCount])).toEqual([
			[3, 60, 1],
			[2, 30, 1],
			[1, 10, 1]
		]);
	});
});
