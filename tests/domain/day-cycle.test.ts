import { describe, expect, test } from 'bun:test';
import {
	computeDayRolloverMinutes,
	getDayCycleOffsetMinutes,
	isAfterMidnightInDayCycle,
	resolveActiveDay
} from '#lib/domain/day-cycle.js';

describe('day-cycle domain', () => {
	test('standard pre-midnight schedule uses midnight rollover (00:00)', () => {
		expect(computeDayRolloverMinutes('08:00', '23:00')).toBe(0);
		expect(computeDayRolloverMinutes('07:00', '23:30')).toBe(0);
	});

	test('overnight schedule computes rollover inside sleep window (bed + 2h buffer)', () => {
		// Wake 13:00, Bed 04:00 -> sleep is 04:00..13:00 (9h) -> rollover at 06:00 (360m)
		expect(computeDayRolloverMinutes('13:00', '04:00')).toBe(6 * 60);
		// Wake 09:00, Bed 01:00 -> rollover at 03:00 (180m)
		expect(computeDayRolloverMinutes('09:00', '01:00')).toBe(3 * 60);
		// Wake 08:00, Bed 00:00 -> rollover at 02:00 (120m)
		expect(computeDayRolloverMinutes('08:00', '00:00')).toBe(2 * 60);
		// Short sleep window: Bed 04:00, Wake 06:00 (2h) -> half sleep = 1h -> 05:00
		expect(computeDayRolloverMinutes('06:00', '04:00')).toBe(5 * 60);
	});

	test('orders overnight timeline items starting from rollover so 00:00-03:59 appear at the end', () => {
		const rollover = computeDayRolloverMinutes('13:00', '04:00'); // 06:00
		const times = ['01:00', '14:00', '03:30', '23:00', '18:00', '00:15'];
		const sorted = [...times].sort(
			(a, b) => getDayCycleOffsetMinutes(a, rollover) - getDayCycleOffsetMinutes(b, rollover)
		);
		expect(sorted).toEqual(['14:00', '18:00', '23:00', '00:15', '01:00', '03:30']);
		expect(isAfterMidnightInDayCycle('14:00', rollover)).toBe(false);
		expect(isAfterMidnightInDayCycle('23:00', rollover)).toBe(false);
		expect(isAfterMidnightInDayCycle('00:15', rollover)).toBe(true);
		expect(isAfterMidnightInDayCycle('03:30', rollover)).toBe(true);
	});

	test('keeps active day on previous calendar date between 00:00 and rollover', () => {
		// 2026-11-28 01:30 Europe/Rome (UTC+1) = 2026-11-28T00:30:00Z
		const lateNight = new Date('2026-11-28T00:30:00Z');
		const cycle = resolveActiveDay(lateNight, 'Europe/Rome', '13:00', '04:00');

		expect(cycle.calendarDateStr).toBe('2026-11-28');
		expect(cycle.activeDateStr).toBe('2026-11-27');
		expect(cycle.currentTimeHHMM).toBe('01:30');
		expect(cycle.rolloverHHMM).toBe('06:00');
		expect(cycle.isAfterMidnightNow).toBe(true);

		// At 01:30, 22:00 is in the past and 02:00 is still ahead!
		const offset2200 = getDayCycleOffsetMinutes('22:00', cycle.rolloverMinutes);
		const offset0200 = getDayCycleOffsetMinutes('02:00', cycle.rolloverMinutes);
		expect(offset2200).toBeLessThan(cycle.currentDayOffsetMinutes);
		expect(offset0200).toBeGreaterThan(cycle.currentDayOffsetMinutes);
	});

	test('rolls over cleanly once clock passes rollover time', () => {
		// 2026-11-28 07:00 Europe/Rome (UTC+1) = 2026-11-28T06:00:00Z
		const nextMorning = new Date('2026-11-28T06:00:00Z');
		const cycle = resolveActiveDay(nextMorning, 'Europe/Rome', '13:00', '04:00');

		expect(cycle.calendarDateStr).toBe('2026-11-28');
		expect(cycle.activeDateStr).toBe('2026-11-28');
		expect(cycle.isAfterMidnightNow).toBe(false);
	});
});
