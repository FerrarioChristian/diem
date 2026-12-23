import { describe, expect, test } from 'bun:test';
import { evaluateFocusCompatibility } from '#lib/domain/focus.js';
import { computeClockSpanMinutes, computeDailyBudget } from '../../src/lib/server/domain/budget.js';
import {
	computeRawSecondsInRange,
	computeWallClockSecondsInRange,
	mergeTimeIntervals
} from '../../src/lib/server/domain/duration.js';
import { zonedDateTimeToUtc } from '../../src/lib/utils/date.js';

describe('Focus compatibility rules', () => {
	const lowSession = {
		id: 's1',
		activityId: 'a-cook',
		activityName: 'Cooking',
		focusLevel: 'LOW' as const
	};
	const mediumSession = {
		id: 's2',
		activityId: 'a-stretch',
		activityName: 'Stretching',
		focusLevel: 'MEDIUM' as const
	};
	const highSession = {
		id: 's3',
		activityId: 'a-code',
		activityName: 'TimeTrack',
		focusLevel: 'HIGH' as const
	};

	test('LOW + LOW and LOW + MEDIUM are compatible', () => {
		expect(evaluateFocusCompatibility([lowSession], 'LOW', 'a-podcast').compatible).toBe(true);
		expect(evaluateFocusCompatibility([lowSession], 'MEDIUM', 'a-stretch').compatible).toBe(true);
		expect(evaluateFocusCompatibility([mediumSession], 'LOW', 'a-podcast').compatible).toBe(true);
	});

	test('HIGH conflicts with any active session, and active HIGH conflicts with any incoming', () => {
		const res1 = evaluateFocusCompatibility([lowSession], 'HIGH', 'a-code');
		expect(res1.compatible).toBe(false);
		expect(res1.conflicting).toHaveLength(1);

		const res2 = evaluateFocusCompatibility([highSession], 'LOW', 'a-cook');
		expect(res2.compatible).toBe(false);
		expect(res2.conflicting[0].activityId).toBe('a-code');
	});

	test('MEDIUM + MEDIUM triggers a soft conflict', () => {
		const res = evaluateFocusCompatibility([mediumSession], 'MEDIUM', 'a-email');
		expect(res.compatible).toBe(false);
		expect(res.conflicting[0].activityId).toBe('a-stretch');
	});
});

describe('Wall-clock interval union vs raw time math', () => {
	const tz = 'Europe/Rome';
	const dayStart = zonedDateTimeToUtc('2026-11-26', 0, 0, 0, tz);
	const dayEnd = zonedDateTimeToUtc('2026-11-27', 0, 0, 0, tz);

	test('mergeTimeIntervals collapses overlapping and adjacent spans', () => {
		const merged = mergeTimeIntervals([
			{ startMs: 100, endMs: 300 },
			{ startMs: 200, endMs: 500 },
			{ startMs: 500, endMs: 600 },
			{ startMs: 800, endMs: 900 }
		]);
		expect(merged).toEqual([
			{ startMs: 100, endMs: 600 },
			{ startMs: 800, endMs: 900 }
		]);
	});

	test('concurrent Cooking + Podcast counts 30m each raw, but 30m wall-clock', () => {
		const sessions = [
			{
				startAt: zonedDateTimeToUtc('2026-11-26', 19, 0, 0, tz),
				endAt: zonedDateTimeToUtc('2026-11-26', 19, 30, 0, tz)
			},
			{
				startAt: zonedDateTimeToUtc('2026-11-26', 19, 0, 0, tz),
				endAt: zonedDateTimeToUtc('2026-11-26', 19, 30, 0, tz)
			}
		];

		expect(computeRawSecondsInRange(sessions, dayStart, dayEnd)).toBe(3600);
		expect(computeWallClockSecondsInRange(sessions, dayStart, dayEnd)).toBe(1800);
	});
});

describe('Daily waking & sleep budget engine', () => {
	test('computes overnight sleep and daytime wake spans accurately', () => {
		expect(computeClockSpanMinutes('23:30', '07:30')).toBe(480);
		expect(computeClockSpanMinutes('08:00', '23:30')).toBe(930);
	});

	test('splits committed workload by focus level and computes free time + multitask bonus', () => {
		const res = computeDailyBudget({
			wakeTime: '08:00',
			bedTime: '23:30',
			sleepTargetMinutes: 480,
			loggedSleepMinutes: 450, // 7h 30m logged -> 16h 30m (990m) waking
			trackedWallClockSeconds: 3600, // 60m real
			trackedRawSeconds: 5400, // 90m raw -> 30m multitasked bonus
			committedItems: [
				{ minutes: 120, focusLevel: 'HIGH', completed: false },
				{ minutes: 30, focusLevel: 'MEDIUM', completed: false },
				{ minutes: 60, focusLevel: 'LOW', completed: true }
			]
		});

		expect(res.isSleepLogged).toBe(true);
		expect(res.wakingBudgetMinutes).toBe(990);
		expect(res.plannedTotalMinutes).toBe(210);
		expect(res.plannedRemainingMinutes).toBe(150);
		expect(res.plannedByFocus).toEqual({ HIGH: 120, MEDIUM: 30, LOW: 60 });
		expect(res.multitaskedBonusMinutes).toBe(30);
		expect(res.remainingFreeMinutes).toBe(990 - 210);
		expect(res.overbookedMinutes).toBe(0);
	});

	test('computes real-time day pacing, remaining awake time and free space across overnight schedules', () => {
		// Overnight schedule: wake 13:00 -> bed 04:00 (15h = 900m awake), rollover 06:00 (360m)
		// Current time: 01:00 (12h elapsed = 720m, 3h = 180m awake remaining -> 80% elapsed)
		const res = computeDailyBudget({
			wakeTime: '13:00',
			bedTime: '04:00',
			currentTimeHHMM: '01:00',
			rolloverMinutes: 360,
			sleepTargetMinutes: 540,
			loggedSleepMinutes: null,
			trackedWallClockSeconds: 3600,
			trackedRawSeconds: 3600,
			committedItems: [
				{ minutes: 60, focusLevel: 'HIGH', completed: true },
				{ minutes: 60, focusLevel: 'LOW', completed: false }
			]
		});

		expect(res.wakingElapsedMinutes).toBe(720);
		expect(res.wakingRemainingMinutes).toBe(180);
		expect(res.dayElapsedPercent).toBe(80);
		expect(res.completedItemCount).toBe(1);
		expect(res.totalItemCount).toBe(2);
		expect(res.taskCompletionPercent).toBe(50);
		expect(res.remainingTrulyFreeMinutes).toBe(120);
		expect(res.remainingOverbookedMinutes).toBe(0);
		expect(res.paceStatus).toBe('BEHIND');
	});
});
