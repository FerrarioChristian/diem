import { describe, expect, test } from 'bun:test';
import { zonedDateTimeToUtc } from '#lib/utils/date.js';
import { splitSessionByDay } from '#lib/server/domain/duration.js';

function formatLocal(date: Date, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(date);
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
	return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

describe('zonedDateTimeToUtc DST transitions', () => {
	test('Europe/Rome spring-forward (2026-03-29) and fall-back (2026-10-25)', () => {
		const beforeSpring = zonedDateTimeToUtc('2026-03-29', 1, 30, 0, 'Europe/Rome');
		expect(formatLocal(beforeSpring, 'Europe/Rome')).toBe('2026-03-29 01:30:00');
		expect(beforeSpring.toISOString()).toBe('2026-03-29T00:30:00.000Z');

		// Non-existent gap hour (02:30 jumps to 03:30 CEST)
		const gapSpring = zonedDateTimeToUtc('2026-03-29', 2, 30, 0, 'Europe/Rome');
		expect(formatLocal(gapSpring, 'Europe/Rome')).toBe('2026-03-29 03:30:00');

		const beforeFall = zonedDateTimeToUtc('2026-10-25', 1, 30, 0, 'Europe/Rome');
		expect(formatLocal(beforeFall, 'Europe/Rome')).toBe('2026-10-25 01:30:00');
		expect(beforeFall.toISOString()).toBe('2026-10-24T23:30:00.000Z');
	});

	test('America/New_York spring-forward (2026-03-08) and fall-back (2026-11-01)', () => {
		const springAfter = zonedDateTimeToUtc('2026-03-08', 3, 0, 0, 'America/New_York');
		expect(formatLocal(springAfter, 'America/New_York')).toBe('2026-03-08 03:00:00');
		expect(springAfter.toISOString()).toBe('2026-03-08T07:00:00.000Z');

		const fallAfter = zonedDateTimeToUtc('2026-11-01', 3, 0, 0, 'America/New_York');
		expect(formatLocal(fallAfter, 'America/New_York')).toBe('2026-11-01 03:00:00');
		expect(fallAfter.toISOString()).toBe('2026-11-01T08:00:00.000Z');
	});

	test('Australia/Sydney UTC+ midnight DST transitions do not shift date or drop sessions', () => {
		// Fall-back day: 2026-04-05 00:00 AEDT (+11)
		const fallMidnight = zonedDateTimeToUtc('2026-04-05', 0, 0, 0, 'Australia/Sydney');
		expect(formatLocal(fallMidnight, 'Australia/Sydney')).toBe('2026-04-05 00:00:00');
		expect(fallMidnight.toISOString()).toBe('2026-04-04T13:00:00.000Z');

		// Spring-forward day: 2026-10-04 00:00 AEST (+10)
		const springMidnight = zonedDateTimeToUtc('2026-10-04', 0, 0, 0, 'Australia/Sydney');
		expect(formatLocal(springMidnight, 'Australia/Sydney')).toBe('2026-10-04 00:00:00');
		expect(springMidnight.toISOString()).toBe('2026-10-03T14:00:00.000Z');

		// 30m session just after midnight on 2026-04-05 must NOT disappear
		const slices = splitSessionByDay(
			{
				startAt: new Date('2026-04-04T13:15:00.000Z'),
				endAt: new Date('2026-04-04T13:45:00.000Z')
			},
			'Australia/Sydney'
		);
		expect(slices).toHaveLength(1);
		expect(slices[0].date).toBe('2026-04-05');
		expect(slices[0].seconds).toBe(1800);
	});
});
