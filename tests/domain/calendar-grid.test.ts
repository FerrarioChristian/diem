import { describe, expect, test } from 'bun:test';
import {
	computeDraggedTimeSlot,
	computeResizedDuration,
	minuteOffsetToHm,
	snapMinutes
} from '#lib/domain/calendar-grid.js';

describe('calendar week grid drag-and-drop & resize math', () => {
	test('snapMinutes rounds to nearest 15-minute increment', () => {
		expect(snapMinutes(7)).toBe(0);
		expect(snapMinutes(8)).toBe(15);
		expect(snapMinutes(37)).toBe(30);
		expect(snapMinutes(53)).toBe(60);
	});

	test('minuteOffsetToHm handles standard and overnight wrap-around times', () => {
		expect(minuteOffsetToHm(8 * 60, 90)).toBe('09:30');
		expect(minuteOffsetToHm(12 * 60, 13 * 60 + 15)).toBe('01:15');
		expect(minuteOffsetToHm(22 * 60, 180)).toBe('01:00');
	});

	test('computeDraggedTimeSlot snaps to 15m and clamps within grid bounds', () => {
		// Grid starts at 08:00, 16h span (960m), 44px/hr
		const mid = computeDraggedTimeSlot({
			startMinute: 8 * 60,
			totalMinutes: 16 * 60,
			pointerOffsetPx: 2.25 * 44, // 2h15m -> 10:15
			hourHeightPx: 44,
			durationMinutes: 60
		});
		expect(mid.offsetMinutes).toBe(135);
		expect(mid.timeHm).toBe('10:15');
		expect(mid.topPx).toBe(99);

		// Dragged above top -> clamps to 08:00
		const clampedTop = computeDraggedTimeSlot({
			startMinute: 8 * 60,
			totalMinutes: 16 * 60,
			pointerOffsetPx: -50,
			hourHeightPx: 44,
			durationMinutes: 45
		});
		expect(clampedTop.offsetMinutes).toBe(0);
		expect(clampedTop.timeHm).toBe('08:00');

		// Dragged past bottom -> clamps to totalMinutes - 15 (23:45)
		const clampedBottom = computeDraggedTimeSlot({
			startMinute: 8 * 60,
			totalMinutes: 16 * 60,
			pointerOffsetPx: 20 * 44,
			hourHeightPx: 44,
			durationMinutes: 60
		});
		expect(clampedBottom.offsetMinutes).toBe(16 * 60 - 15);
		expect(clampedBottom.timeHm).toBe('23:45');
	});

	test('computeResizedDuration snaps to 15m and enforces min/max bounds', () => {
		// Block starts at offset 120m (10:00), pointer at 210m (11:30) -> 90m
		const res = computeResizedDuration({
			startOffsetMinutes: 120,
			totalMinutes: 16 * 60,
			pointerOffsetPx: 3.5 * 44,
			hourHeightPx: 44
		});
		expect(res.durationMinutes).toBe(90);

		// Pointer above start -> clamps to minimum 15m
		const minRes = computeResizedDuration({
			startOffsetMinutes: 120,
			totalMinutes: 16 * 60,
			pointerOffsetPx: 1 * 44,
			hourHeightPx: 44
		});
		expect(minRes.durationMinutes).toBe(15);

		// Respects custom maxDuration (e.g. 360m for routines)
		const maxRes = computeResizedDuration({
			startOffsetMinutes: 0,
			totalMinutes: 16 * 60,
			pointerOffsetPx: 10 * 44,
			hourHeightPx: 44,
			maxDuration: 360
		});
		expect(maxRes.durationMinutes).toBe(360);
	});
});
