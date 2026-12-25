import { describe, expect, test } from 'bun:test';
import { activitySchema, manualSessionFormSchema } from '#lib/schemas/activity.js';
import { changePasswordSchema, loginSchema, registerSchema } from '#lib/schemas/auth.js';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { categorySchema } from '#lib/schemas/category.js';
import {
	calendarDateSchema,
	isValidTimeZone,
	isValidUuid,
	optionalCalendarDateSchema,
	optionalTimeHmSchema
} from '#lib/schemas/common.js';
import { goalSchema } from '#lib/schemas/goal.js';
import {
	batchSessionCompletionSchema,
	routineGroupSchema,
	routineSchema,
	updateEstimateSchema
} from '#lib/schemas/routine.js';
import { scheduleSettingsSchema, sleepLogSchema } from '#lib/schemas/sleep.js';
import { tagNamesListSchema, tagSchema } from '#lib/schemas/tag.js';
import {
	startSessionApiSchema,
	stopSessionWrapUpSchema,
	todoSchema,
	updatePomodoroSchema
} from '#lib/schemas/todo.js';
import { resolveSafeTimeZone } from '#lib/utils/date.js';

const VALID_UUID = '1a806e93-e94b-499f-b233-bd005b339105';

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
		expect(isValidUuid(VALID_UUID)).toBe(true);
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

		expect(optionalCalendarDateSchema.parse('')).toBe('');
		expect(optionalCalendarDateSchema.parse(null)).toBeNull();
		expect(optionalCalendarDateSchema.parse('2026-12-21')).toBe('2026-12-21');

		expect(optionalTimeHmSchema.parse('')).toBe('');
		expect(optionalTimeHmSchema.parse('09:30')).toBe('09:30');
		expect(optionalTimeHmSchema.safeParse('25:00').success).toBe(false);

		expect(sleepLogSchema.safeParse({ date: '2026-02-31', durationMinutes: 480 }).success).toBe(
			false
		);
		expect(sleepLogSchema.safeParse({ date: '2026-12-21', durationMinutes: 480 }).success).toBe(
			true
		);
	});
});

describe('auth schemas', () => {
	test('loginSchema requires non-empty trimmed username and password', () => {
		expect(loginSchema.safeParse({ username: '  ', password: 'abc' }).success).toBe(false);
		expect(loginSchema.safeParse({ username: 'alice', password: '' }).success).toBe(false);
		expect(loginSchema.parse({ username: ' alice ', password: 'secret' }).username).toBe('alice');
	});

	test('registerSchema enforces username charset and matching passwords', () => {
		expect(
			registerSchema.safeParse({
				username: 'bad user!',
				password: 'password123',
				confirmPassword: 'password123'
			}).success
		).toBe(false);

		expect(
			registerSchema.safeParse({
				username: 'alice_1',
				password: 'password123',
				confirmPassword: 'different'
			}).success
		).toBe(false);
	});

	test('changePasswordSchema validates min length and confirmation match', () => {
		expect(
			changePasswordSchema.safeParse({
				currentPassword: 'oldpassword',
				newPassword: '123',
				confirmPassword: '123'
			}).success
		).toBe(false);

		expect(
			changePasswordSchema.safeParse({
				currentPassword: 'oldpassword',
				newPassword: 'newpassword',
				confirmPassword: 'otherpassword'
			}).success
		).toBe(false);

		expect(
			changePasswordSchema.safeParse({
				currentPassword: 'oldpassword',
				newPassword: 'newpassword',
				confirmPassword: 'newpassword'
			}).success
		).toBe(true);
	});

	test('scheduleSettingsSchema validates optional IANA timezone alongside wake/bed/sleep', () => {
		expect(
			scheduleSettingsSchema.safeParse({
				wakeTime: '07:30',
				bedTime: '23:00',
				sleepTargetMinutes: 480
			}).success
		).toBe(true);

		expect(
			scheduleSettingsSchema.safeParse({
				wakeTime: '07:30',
				bedTime: '23:00',
				sleepTargetMinutes: 480,
				timezone: 'America/New_York'
			}).success
		).toBe(true);

		expect(
			scheduleSettingsSchema.safeParse({
				wakeTime: '07:30',
				bedTime: '23:00',
				sleepTargetMinutes: 480,
				timezone: 'Mars/Olympus_Mons'
			}).success
		).toBe(false);
	});
});

describe('activity & manual session schemas', () => {
	test('activitySchema preprocesses empty estimate to null and validates bounds', () => {
		const parsed = activitySchema.parse({
			name: '  Deep Work  ',
			defaultEstimatedMinutes: '',
			tagNames: ['#Focus', '  Dev ']
		});
		expect(parsed.name).toBe('Deep Work');
		expect(parsed.focusLevel).toBe('HIGH');
		expect(parsed.defaultEstimatedMinutes).toBeNull();
		expect(parsed.tagNames).toEqual(['focus', 'dev']);

		expect(activitySchema.safeParse({ name: 'Work', defaultEstimatedMinutes: 0 }).success).toBe(
			false
		);
		expect(activitySchema.safeParse({ name: 'Work', defaultEstimatedMinutes: 721 }).success).toBe(
			false
		);
	});

	test('manualSessionFormSchema rejects endAt earlier than startAt or invalid timestamps', () => {
		expect(
			manualSessionFormSchema.safeParse({
				startAt: '2026-12-21T12:00:00Z',
				endAt: '2026-12-21T11:30:00Z'
			}).success
		).toBe(false);

		expect(
			manualSessionFormSchema.safeParse({
				startAt: 'not-a-date',
				endAt: '2026-12-21T12:00:00Z'
			}).success
		).toBe(false);

		expect(
			manualSessionFormSchema.safeParse({
				startAt: '2026-12-21T10:00:00Z',
				endAt: '2026-12-21T11:30:00Z',
				todoId: VALID_UUID
			}).success
		).toBe(true);
	});
});

describe('calendar dailyPlanItemSchema', () => {
	test('WORK_TARGET requires activityId and positive duration', () => {
		expect(
			dailyPlanItemSchema.safeParse({
				date: '2026-12-21',
				itemType: 'WORK_TARGET',
				plannedMinutes: 60
			}).success
		).toBe(false);

		expect(
			dailyPlanItemSchema.safeParse({
				date: '2026-12-21',
				itemType: 'WORK_TARGET',
				activityId: VALID_UUID,
				plannedMinutes: 0
			}).success
		).toBe(false);

		expect(
			dailyPlanItemSchema.safeParse({
				date: '2026-12-21',
				itemType: 'WORK_TARGET',
				activityId: VALID_UUID,
				plannedMinutes: 45,
				startTime: '10:00'
			}).success
		).toBe(true);
	});

	test('EVENT requires non-empty title and accepts optional duration', () => {
		expect(
			dailyPlanItemSchema.safeParse({
				date: '2026-12-21',
				itemType: 'EVENT',
				title: '   '
			}).success
		).toBe(false);

		expect(
			dailyPlanItemSchema.safeParse({
				date: '2026-12-21',
				itemType: 'EVENT',
				title: 'Dentist',
				startTime: '15:30'
			}).success
		).toBe(true);
	});
});

describe('category, tag, and goal schemas', () => {
	test('categorySchema applies defaults and rejects unknown color/icon', () => {
		const parsed = categorySchema.parse({ name: 'Health' });
		expect(parsed).toEqual({ name: 'Health', color: 'blue', icon: 'folder' });
		expect(categorySchema.safeParse({ name: 'Health', color: 'neon-pink' }).success).toBe(false);
		expect(categorySchema.safeParse({ name: 'Health', icon: 'nonexistent-icon' }).success).toBe(
			false
		);
	});

	test('tagSchema strips leading # and normalizes lowercase', () => {
		expect(tagSchema.parse({ name: '  ###Urgent ' })).toEqual({ name: 'urgent', color: 'slate' });
		expect(tagSchema.safeParse({ name: '###' }).success).toBe(false);
		expect(
			tagNamesListSchema.safeParse(Array.from({ length: 21 }, (_, i) => `tag${i}`)).success
		).toBe(false);
	});

	test('goalSchema enforces positive duration and scope-matched FK', () => {
		expect(
			goalSchema.safeParse({ period: 'WEEKLY', scope: 'global', hours: 0, minutes: 0 }).success
		).toBe(false);
		expect(
			goalSchema.safeParse({ period: 'WEEKLY', scope: 'category', hours: 5, minutes: 0 }).success
		).toBe(false);
		expect(
			goalSchema.safeParse({ period: 'MONTHLY', scope: 'activity', hours: 10, minutes: 0 }).success
		).toBe(false);
		expect(
			goalSchema.safeParse({
				period: 'WEEKLY',
				goalType: 'LIMIT',
				scope: 'activity',
				activityId: VALID_UUID,
				hours: 2,
				minutes: 30
			}).success
		).toBe(true);
	});
});

describe('routine schemas', () => {
	test('routineSchema enforces WEEKLY_DAYS non-empty and max 7 weekdays', () => {
		expect(
			routineSchema.safeParse({
				name: 'Gym',
				recurrenceType: 'WEEKLY_DAYS',
				targetDaysOfWeek: []
			}).success
		).toBe(false);

		expect(
			routineSchema.safeParse({
				name: 'Gym',
				recurrenceType: 'WEEKLY_DAYS',
				targetDaysOfWeek: [1, 2, 3, 4, 5, 6, 7, 1]
			}).success
		).toBe(false);

		expect(
			routineSchema.safeParse({
				name: 'Gym',
				recurrenceType: 'WEEKLY_DAYS',
				targetDaysOfWeek: [1, 3, 5],
				estimatedMinutes: 45,
				preferredTime: '07:30'
			}).success
		).toBe(true);
	});

	test('routineGroupSchema, updateEstimateSchema, and batchSessionCompletionSchema enforce bounds', () => {
		expect(routineGroupSchema.safeParse({ name: 'Morning', preferredTime: '99:99' }).success).toBe(
			false
		);
		expect(routineGroupSchema.safeParse({ name: 'Morning', preferredTime: '07:00' }).success).toBe(
			true
		);
		expect(updateEstimateSchema.safeParse({ estimatedMinutes: 0 }).success).toBe(false);
		expect(updateEstimateSchema.safeParse({ estimatedMinutes: 361 }).success).toBe(false);
		expect(batchSessionCompletionSchema.safeParse({ items: [] }).success).toBe(false);
		expect(
			batchSessionCompletionSchema.safeParse({
				items: [{ routineId: VALID_UUID, actualDurationSeconds: 120 }]
			}).success
		).toBe(true);
	});
});

describe('todo & session API schemas', () => {
	test('todoSchema normalizes optional dates/estimates and validates timeSlot', () => {
		const parsed = todoSchema.parse({
			title: '  Write tests  ',
			estimatedMinutes: '',
			plannedDate: '',
			preferredTime: ''
		});
		expect(parsed.title).toBe('Write tests');
		expect(parsed.estimatedMinutes).toBeNull();
		expect(parsed.plannedDate).toBe('');
		expect(parsed.preferredTime).toBe('');
		expect(parsed.timeSlot).toBe('FLEXIBLE');
	});

	test('startSessionApiSchema requires activityId or planItemId', () => {
		expect(startSessionApiSchema.safeParse({}).success).toBe(false);
		expect(startSessionApiSchema.safeParse({ activityId: VALID_UUID }).success).toBe(true);
		expect(
			startSessionApiSchema.safeParse({ planItemId: VALID_UUID, pomodoroMinutes: 25 }).success
		).toBe(true);
		expect(
			startSessionApiSchema.safeParse({ activityId: VALID_UUID, pomodoroMinutes: 300 }).success
		).toBe(false);
	});

	test('updatePomodoroSchema and stopSessionWrapUpSchema validate limits', () => {
		expect(updatePomodoroSchema.safeParse({ durationMinutes: 25 }).success).toBe(true);
		expect(updatePomodoroSchema.safeParse({ extendMinutes: 200 }).success).toBe(false);
		expect(
			stopSessionWrapUpSchema.safeParse({
				notes: 'Finished!',
				focusQuality: 3,
				markTodoDone: true
			}).success
		).toBe(true);
		expect(stopSessionWrapUpSchema.safeParse({ focusQuality: 0 }).success).toBe(false);
		expect(stopSessionWrapUpSchema.safeParse({ focusQuality: 4 }).success).toBe(false);
		expect(
			stopSessionWrapUpSchema.safeParse({
				notes: 'Finished!',
				markTodoDone: true,
				nextTodoPlannedDate: '2026-02-31'
			}).success
		).toBe(false);
	});
});
