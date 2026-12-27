import { describe, expect, test } from 'bun:test';
import { buildConsistencyHeatmap } from '#lib/domain/heatmap.js';

describe('Consistency heatmap engine', () => {
	const today = '2026-11-25'; // Wednesday

	const completions = [
		{ routineId: 'r1', completedDate: '2026-11-24' }, // Tue
		{ routineId: 'r1', completedDate: '2026-11-23' }, // Mon
		{ routineId: 'r1', completedDate: '2026-11-22' }, // Sun
		{ routineId: 'r2', completedDate: '2026-11-25' }, // Wed (today)
		{ routineId: 'r2', completedDate: '2026-11-21' }, // Sat
		{ routineId: 'r2', completedDate: '2026-11-20' }, // Fri
		{ routineId: 'r2', completedDate: '2026-11-19' }, // Thu
		{ routineId: 'r2', completedDate: '2026-11-18' } // Wed
	];

	test('includes current week without truncating and calculates global streaks', () => {
		const res = buildConsistencyHeatmap({
			completions,
			todayStr: today,
			weeks: 26
		});

		expect(res.weeks).toHaveLength(26);
		const lastWeek = res.weeks[res.weeks.length - 1];
		expect(lastWeek.some((c) => c.date === today)).toBe(true);
		// Nov 18..25 = 8 consecutive days globally!
		expect(res.stats.currentStreak).toBe(8);
		expect(res.stats.longestStreak).toBe(8);
		expect(res.stats.totalCompletions).toBe(8);
		expect(res.stats.activeDays).toBe(8);
	});

	test('recalculates currentStreak and longestStreak accurately when filtered by routineId', () => {
		// r1 has Nov 22, 23, 24 (today Nov 25 uncompleted -> grace preserves streak of 3!)
		const r1 = buildConsistencyHeatmap({
			completions,
			todayStr: today,
			weeks: 26,
			routineId: 'r1'
		});
		expect(r1.stats.currentStreak).toBe(3);
		expect(r1.stats.longestStreak).toBe(3);
		expect(r1.stats.totalCompletions).toBe(3);

		// r2 has today (Nov 25) -> currentStreak = 1, and Nov 18..21 -> longestStreak = 4
		const r2 = buildConsistencyHeatmap({
			completions,
			todayStr: today,
			weeks: 26,
			routineId: 'r2'
		});
		expect(r2.stats.currentStreak).toBe(1);
		expect(r2.stats.longestStreak).toBe(4);
		expect(r2.stats.totalCompletions).toBe(5);
	});
});
