import { describe, expect, test } from 'bun:test';
import {
	computeCountdownSnapshot,
	computeElapsedSeconds,
	computeTimerSnapshot,
	createCompletionTracker,
	toEpochMs
} from '#lib/domain/timer.js';

describe('timer domain engine', () => {
	test('toEpochMs parses ISO strings, Dates, numbers, and rejects invalid inputs', () => {
		expect(toEpochMs(null)).toBeNull();
		expect(toEpochMs(undefined)).toBeNull();
		expect(toEpochMs('not-a-date')).toBeNull();
		expect(toEpochMs(Number.NaN)).toBeNull();
		expect(toEpochMs(1_700_000_000_000)).toBe(1_700_000_000_000);
		expect(toEpochMs('2026-04-05T10:00:00.000Z')).toBe(Date.parse('2026-04-05T10:00:00.000Z'));
		expect(toEpochMs(new Date('2026-04-05T10:00:00.000Z'))).toBe(
			Date.parse('2026-04-05T10:00:00.000Z')
		);
	});

	test('computeElapsedSeconds combines accumulated and live wall-clock segment without negative drift', () => {
		expect(computeElapsedSeconds(120, null, 10_000)).toBe(120);
		expect(computeElapsedSeconds(120, 10_000, 15_900)).toBe(125);
		// Clock skew (now < segmentStartedAt) clamps to 0 live seconds
		expect(computeElapsedSeconds(60, 20_000, 10_000)).toBe(60);
	});

	test('computeTimerSnapshot handles stopwatch running, paused, and countdown completion', () => {
		const paused = computeTimerSnapshot({
			mode: 'stopwatch',
			accumulatedSeconds: 90,
			segmentStartedAtMs: null,
			targetSeconds: 300,
			nowMs: 50_000
		});
		expect(paused).toEqual({
			elapsedSeconds: 90,
			remainingSeconds: 210,
			progressPercent: 30,
			status: 'paused'
		});

		const runningCountdown = computeTimerSnapshot({
			mode: 'countdown',
			accumulatedSeconds: 60,
			segmentStartedAtMs: 100_000,
			targetSeconds: 300,
			nowMs: 190_000
		});
		expect(runningCountdown).toEqual({
			elapsedSeconds: 150,
			remainingSeconds: 150,
			progressPercent: 50,
			status: 'running'
		});

		const completedCountdown = computeTimerSnapshot({
			mode: 'countdown',
			accumulatedSeconds: 200,
			segmentStartedAtMs: 100_000,
			targetSeconds: 300,
			nowMs: 250_000
		});
		expect(completedCountdown).toEqual({
			elapsedSeconds: 350,
			remainingSeconds: 0,
			progressPercent: 100,
			status: 'completed'
		});
	});

	test('computeCountdownSnapshot calculates remaining seconds, progress, and completion', () => {
		const endAtMs = 1_000_000;
		const mid = computeCountdownSnapshot({
			endAtMs,
			totalSeconds: 1500, // 25m
			nowMs: endAtMs - 750_000
		});
		expect(mid).toEqual({
			remainingSeconds: 750,
			progressPercent: 50,
			status: 'running'
		});

		const done = computeCountdownSnapshot({
			endAtMs,
			totalSeconds: 1500,
			nowMs: endAtMs + 5_000
		});
		expect(done).toEqual({
			remainingSeconds: 0,
			progressPercent: 100,
			status: 'completed'
		});
	});

	test('createCompletionTracker notifies after background throttling without spamming stale timers', () => {
		const tracker = createCompletionTracker();

		// Already expired 60s before page load -> should NOT notify
		expect(tracker.evaluate([{ key: 'stale:1', remainingSeconds: 0, overdueSeconds: 60 }])).toEqual(
			[]
		);

		// Seen running, then tab returns 180s after expiry -> MUST notify once
		expect(tracker.evaluate([{ key: 'live:1', remainingSeconds: 120 }])).toEqual([]);
		expect(tracker.evaluate([{ key: 'live:1', remainingSeconds: 0, overdueSeconds: 180 }])).toEqual(
			['live:1']
		);
		// Subsequent ticks do not re-trigger
		expect(tracker.evaluate([{ key: 'live:1', remainingSeconds: 0, overdueSeconds: 185 }])).toEqual(
			[]
		);

		// Extending countdown creates a new key -> triggers again when that key finishes
		expect(tracker.evaluate([{ key: 'live:2', remainingSeconds: 300 }])).toEqual([]);
		expect(tracker.evaluate([{ key: 'live:2', remainingSeconds: 0, overdueSeconds: 2 }])).toEqual([
			'live:2'
		]);
	});
});
