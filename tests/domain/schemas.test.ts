import { describe, expect, test } from 'bun:test';
import { registerSchema } from '#lib/schemas/auth.js';
import { calendarDateSchema, isValidTimeZone, isValidUuid } from '#lib/schemas/common.js';
import { sleepLogSchema } from '#lib/schemas/sleep.js';
import { resolveSafeTimeZone } from '#lib/utils/date.js';

describe('common validation schemas (H1, H2, H3)', () => {
	test('H1: validates IANA timezones in registerSchema and falls back safely', () => {
		expect(isValidTimeZone('Europe/Rome')).toBe(true);
		expect(isValidTimeZone('America/New_York')).toBe(true);
		expect(isValidTimeZone('UTC')).toBe(true);
		expect(isValidTimeZone('Invalid/Zone')).toBe(false);

		const bad = registerSchema.safeParse({
			username: 'alice',
			password: 'secretpassword',
			confirmPassword: 'secretpassword',
			timezone: 'Pippo/Pluto'
		});
		expect(bad.success).toBe(false);

		const good = registerSchema.safeParse({
			username: 'alice',
			password: 'secretpassword',
			confirmPassword: 'secretpassword',
			timezone: 'Europe/Rome'
		});
		expect(good.success).toBe(true);

		expect(resolveSafeTimeZone('Pippo/Pluto')).toBe('Europe/Rome');
		expect(resolveSafeTimeZone('America/New_York')).toBe('America/New_York');
	});

	test('H2: validates UUID format strictly', () => {
		expect(isValidUuid('1a806e93-e94b-499f-b233-bd005b339105')).toBe(true);
		expect(isValidUuid('ciao')).toBe(false);
		expect(isValidUuid('')).toBe(false);
		expect(isValidUuid('1234')).toBe(false);
	});

	test('H3: rejects impossible calendar dates (2026-02-31, 2026-13-01) and allows leap days', () => {
		expect(calendarDateSchema.safeParse('2026-02-31').success).toBe(false);
		expect(calendarDateSchema.safeParse('2026-13-01').success).toBe(false);
		expect(calendarDateSchema.safeParse('2026-04-31').success).toBe(false);
		expect(calendarDateSchema.safeParse('2024-02-29').success).toBe(true);
		expect(calendarDateSchema.safeParse('2026-02-29').success).toBe(false);

		expect(sleepLogSchema.safeParse({ date: '2026-02-31', durationMinutes: 480 }).success).toBe(
			false
		);
		expect(sleepLogSchema.safeParse({ date: '2026-12-21', durationMinutes: 480 }).success).toBe(
			true
		);
	});
});
