import { describe, expect, test } from 'bun:test';
import { computePlannedDayBudget, detectTimeBlockOverlaps } from '#lib/domain/planner.js';
import { addMinutesToHm } from '#lib/utils/date.js';

describe('Tomorrow planner domain', () => {
	test('splits planned workload across Work, Routines, Events, Free Buffer, and Focus Mix', () => {
		// 13:00 -> 04:00 = 15h = 900m waking capacity
		const budget = computePlannedDayBudget({
			wakeTime: '13:00',
			bedTime: '04:00',
			items: [
				{ category: 'WORK', minutes: 180, focusLevel: 'HIGH' },
				{ category: 'WORK', minutes: 60, focusLevel: 'MEDIUM' },
				{ category: 'ROUTINE', minutes: 45, focusLevel: 'LOW' },
				{ category: 'ROUTINE', minutes: 15, focusLevel: 'LOW' },
				{ category: 'EVENT', minutes: 60, focusLevel: 'MEDIUM' }
			]
		});

		expect(budget.wakingCapacityMinutes).toBe(900);
		expect(budget.totalPlannedMinutes).toBe(360);
		expect(budget.workMinutes).toBe(240);
		expect(budget.workCount).toBe(2);
		expect(budget.routineMinutes).toBe(60);
		expect(budget.routineCount).toBe(2);
		expect(budget.eventMinutes).toBe(60);
		expect(budget.eventCount).toBe(1);
		expect(budget.freeBufferMinutes).toBe(540);
		expect(budget.overbookedMinutes).toBe(0);
		expect(budget.utilizationPercent).toBe(40);
		expect(budget.freePercent).toBe(60);
		expect(budget.byFocus).toEqual({ HIGH: 180, MEDIUM: 120, LOW: 60 });
		expect(budget.status).toBe('LIGHT');
	});

	test('flags OVERBOOKED status when planned items exceed waking window', () => {
		const budget = computePlannedDayBudget({
			wakeTime: '08:00',
			bedTime: '18:00', // 10h = 600m
			items: [
				{ category: 'WORK', minutes: 420, focusLevel: 'HIGH' },
				{ category: 'ROUTINE', minutes: 240, focusLevel: 'LOW' }
			]
		});

		expect(budget.overbookedMinutes).toBe(60);
		expect(budget.freeBufferMinutes).toBe(0);
		expect(budget.status).toBe('OVERBOOKED');
	});

	test('detects overlapping time blocks including spans crossing midnight in overnight day cycle', () => {
		const rollover = 6 * 60; // 06:00 rollover
		const overlaps = detectTimeBlockOverlaps(
			[
				{ id: '1', title: 'Deep Coding', time: '14:00', estimatedMinutes: 120 },
				{ id: '2', title: 'Doctor Call', time: '15:30', estimatedMinutes: 30 },
				{ id: '3', title: 'Dinner', time: '20:00', estimatedMinutes: 45 },
				{ id: '4', title: 'Late Review', time: '23:30', estimatedMinutes: 60 }, // 23:30..00:30
				{ id: '5', title: 'Night Reading', time: '00:15', estimatedMinutes: 30 } // collides with Late Review!
			],
			rollover
		);

		expect(overlaps.get('1')).toEqual(['Doctor Call']);
		expect(overlaps.get('2')).toEqual(['Deep Coding']);
		expect(overlaps.has('3')).toBe(false);
		expect(overlaps.get('4')).toEqual(['Night Reading']);
		expect(overlaps.get('5')).toEqual(['Late Review']);
	});

	test('addMinutesToHm computes estimated end times including midnight wraparound', () => {
		expect(addMinutesToHm('14:00', 30)).toBe('14:30');
		expect(addMinutesToHm('14:45', 45)).toBe('15:30');
		expect(addMinutesToHm('23:30', 60)).toBe('00:30');
		expect(addMinutesToHm('14:00', 0)).toBeNull();
		expect(addMinutesToHm('14:00', null)).toBeNull();
		expect(addMinutesToHm(null, 30)).toBeNull();
	});
});
