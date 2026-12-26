import { describe, expect, test } from 'bun:test';
import {
	computeNextDueDate,
	computeSkipUntilDate,
	describeRecurrence,
	evaluateRoutine
} from '#lib/domain/recurrence.js';

describe('Routine recurrence engine', () => {
	const today = '2026-11-25'; // Wednesday (ISO weekday 3)

	test('DAYS_INTERVAL: never completed is due today', () => {
		const res = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 5,
				targetDaysOfWeek: null,
				lastCompletedDate: null
			},
			today
		);
		expect(res.status).toBe('DUE_TODAY');
		expect(res.nextDueDate).toBe(today);
		expect(res.isDueOrOverdue).toBe(true);
		expect(res.onTimeIfCompletedToday).toBe(true);
	});

	test('DAYS_INTERVAL: overdue when lastCompleted + interval < today', () => {
		const res = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 7,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-16'
			},
			today
		);
		expect(res.status).toBe('OVERDUE');
		expect(res.nextDueDate).toBe('2026-11-23');
		expect(res.daysOverdue).toBe(2);
		expect(res.isDueOrOverdue).toBe(true);
		expect(res.onTimeIfCompletedToday).toBe(false);
	});

	test('DAYS_INTERVAL: completed today pushes nextDueDate forward by interval', () => {
		const res = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 3,
				targetDaysOfWeek: null,
				lastCompletedDate: today
			},
			today
		);
		expect(res.status).toBe('COMPLETED_TODAY');
		expect(res.nextDueDate).toBe('2026-11-28');
		expect(res.daysUntilDue).toBe(3);
		expect(res.isDueOrOverdue).toBe(false);
	});

	test('WEEKLY_DAYS: missed Monday when today is Wednesday (Mon/Fri schedule) is OVERDUE', () => {
		const res = evaluateRoutine(
			{
				recurrenceType: 'WEEKLY_DAYS',
				frequencyDays: null,
				targetDaysOfWeek: [1, 5], // Mon, Fri
				lastCompletedDate: '2026-11-20' // Previous Friday
			},
			today // Wednesday
		);
		expect(res.status).toBe('OVERDUE');
		expect(res.nextDueDate).toBe('2026-11-23'); // Missed Monday
		expect(res.daysOverdue).toBe(2);
	});

	test('WEEKLY_DAYS: if today is a target weekday, status is DUE_TODAY', () => {
		const res = evaluateRoutine(
			{
				recurrenceType: 'WEEKLY_DAYS',
				frequencyDays: null,
				targetDaysOfWeek: [1, 3], // Mon, Wed
				lastCompletedDate: '2026-11-18' // Last Wed (missed Mon 23rd)
			},
			today // Wed 25th
		);
		expect(res.status).toBe('DUE_TODAY');
		expect(res.nextDueDate).toBe(today);
		expect(res.onTimeIfCompletedToday).toBe(true);
	});

	test('WEEKLY_DAYS: completed today moves nextDueDate to next scheduled weekday', () => {
		const next = computeNextDueDate(
			{
				recurrenceType: 'WEEKLY_DAYS',
				frequencyDays: null,
				targetDaysOfWeek: [3, 7], // Wed, Sun
				lastCompletedDate: today // Wed 25th
			},
			today
		);
		expect(next).toBe('2026-11-29'); // Sunday
	});

	test('computeNextDueDate matches evaluateRoutine when postponedUntil === todayStr', () => {
		const input = {
			recurrenceType: 'DAYS_INTERVAL' as const,
			frequencyDays: 7,
			targetDaysOfWeek: null,
			lastCompletedDate: '2026-11-10', // base due Nov 17 (overdue)
			postponedUntil: today
		};
		const ev = evaluateRoutine(input, today);
		expect(ev.status).toBe('DUE_TODAY');
		expect(ev.nextDueDate).toBe(today);
		expect(computeNextDueDate(input, today)).toBe(ev.nextDueDate);
	});

	test('describeRecurrence formats readable English descriptions', () => {
		expect(
			describeRecurrence({
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 1,
				targetDaysOfWeek: null
			})
		).toBe('Every day');
		expect(
			describeRecurrence({
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 7,
				targetDaysOfWeek: null
			})
		).toBe('Every week');
		expect(
			describeRecurrence({
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 14,
				targetDaysOfWeek: null
			})
		).toBe('Every 2 weeks');
		expect(
			describeRecurrence({
				recurrenceType: 'WEEKLY_DAYS',
				frequencyDays: null,
				targetDaysOfWeek: [4, 1]
			})
		).toBe('Every Mon, Thu');
	});

	test('supports postpone, skip occurrence, and pull-forward to today', () => {
		// Postponed until tomorrow -> status POSTPONED, not due today
		const postponed = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 7,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-18',
				postponedUntil: '2026-11-26'
			},
			today
		);
		expect(postponed.status).toBe('POSTPONED');
		expect(postponed.isDueOrOverdue).toBe(false);
		expect(postponed.nextDueDate).toBe('2026-11-26');

		// On the postponed date, becomes DUE_TODAY (on time)
		const onPostponedDay = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 7,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-18',
				postponedUntil: today
			},
			today
		);
		expect(onPostponedDay.status).toBe('DUE_TODAY');
		expect(onPostponedDay.isDueOrOverdue).toBe(true);

		// Skip occurrence advances to next cycle cleanly
		const skipDate = computeSkipUntilDate(
			{ recurrenceType: 'DAYS_INTERVAL', frequencyDays: 7, targetDaysOfWeek: null },
			today
		);
		expect(skipDate).toBe('2026-12-02');
		const skipped = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 7,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-18',
				skippedUntil: skipDate
			},
			today
		);
		expect(skipped.status).toBe('UPCOMING');
		expect(skipped.nextDueDate).toBe('2026-12-02');

		// Pull tomorrow's task into today -> DUE_TODAY with isPulledEarly = true
		const pulled = evaluateRoutine(
			{
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 14,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-12', // Normally due Nov 26 (tomorrow)
				pulledToDate: today
			},
			today
		);
		expect(pulled.status).toBe('DUE_TODAY');
		expect(pulled.isDueOrOverdue).toBe(true);
		expect(pulled.isPulledEarly).toBe(true);
	});

	test('MONTHLY_DATE clamps day 31 to shorter months and advances accurately across leap/non-leap years', () => {
		const evFeb = evaluateRoutine(
			{
				recurrenceType: 'MONTHLY_DATE',
				frequencyDays: null,
				targetDaysOfWeek: null,
				targetDayOfMonth: 31,
				lastCompletedDate: '2026-01-31'
			},
			'2026-02-28'
		);
		expect(evFeb.status).toBe('DUE_TODAY');
		expect(evFeb.nextDueDate).toBe('2026-02-28');

		const evLeap = evaluateRoutine(
			{
				recurrenceType: 'MONTHLY_DATE',
				frequencyDays: null,
				targetDaysOfWeek: null,
				targetDayOfMonth: 31,
				lastCompletedDate: '2024-01-31'
			},
			'2024-02-28'
		);
		expect(evLeap.status).toBe('UPCOMING');
		expect(evLeap.nextDueDate).toBe('2024-02-29');

		const skipNext = computeSkipUntilDate(
			{
				recurrenceType: 'MONTHLY_DATE',
				frequencyDays: null,
				targetDaysOfWeek: null,
				targetDayOfMonth: 15
			},
			'2026-03-15'
		);
		expect(skipNext).toBe('2026-04-15');

		expect(
			describeRecurrence({
				recurrenceType: 'MONTHLY_DATE',
				frequencyDays: null,
				targetDaysOfWeek: null,
				targetDayOfMonth: 1
			})
		).toBe('Monthly on day 1');
	});
});
