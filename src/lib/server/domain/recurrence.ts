import { addDays, diffDays, getIsoWeekday } from '#lib/utils/date.js';

export type RoutineRecurrenceType = 'DAYS_INTERVAL' | 'WEEKLY_DAYS';
export type RoutineStatus = 'OVERDUE' | 'DUE_TODAY' | 'COMPLETED_TODAY' | 'POSTPONED' | 'UPCOMING';

export interface RecurrenceInput {
	recurrenceType: RoutineRecurrenceType;
	frequencyDays: number | null;
	targetDaysOfWeek: number[] | null;
	lastCompletedDate: string | null;
	postponedUntil?: string | null;
	skippedUntil?: string | null;
	pulledToDate?: string | null;
}

export interface RoutineEvaluation {
	status: RoutineStatus;
	nextDueDate: string;
	daysOverdue: number;
	daysUntilDue: number;
	isDueOrOverdue: boolean;
	isPulledEarly: boolean;
	onTimeIfCompletedToday: boolean;
}

const WEEKDAY_SHORT: Record<number, string> = {
	1: 'Mon',
	2: 'Tue',
	3: 'Wed',
	4: 'Thu',
	5: 'Fri',
	6: 'Sat',
	7: 'Sun'
};

export function normalizeTargetWeekdays(days: number[] | null | undefined): number[] {
	if (!days || days.length === 0) return [1];
	const valid = Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)));
	valid.sort((a, b) => a - b);
	return valid.length > 0 ? valid : [1];
}

function findNextMatchingWeekday(fromDateStr: string, weekdays: Set<number>): string {
	for (let i = 0; i < 7; i++) {
		const candidate = addDays(fromDateStr, i);
		if (weekdays.has(getIsoWeekday(candidate))) {
			return candidate;
		}
	}
	return fromDateStr;
}

/**
 * Computes the base cycle next due date ('YYYY-MM-DD') ignoring postpone/skip/pull overrides.
 */
export function computeBaseNextDueDate(
	input: Pick<
		RecurrenceInput,
		'recurrenceType' | 'frequencyDays' | 'targetDaysOfWeek' | 'lastCompletedDate'
	>,
	todayStr: string
): string {
	if (input.recurrenceType === 'WEEKLY_DAYS') {
		const weekdaySet = new Set(normalizeTargetWeekdays(input.targetDaysOfWeek));

		if (!input.lastCompletedDate) {
			return findNextMatchingWeekday(todayStr, weekdaySet);
		}

		if (input.lastCompletedDate >= todayStr) {
			return findNextMatchingWeekday(addDays(todayStr, 1), weekdaySet);
		}

		if (weekdaySet.has(getIsoWeekday(todayStr))) {
			return todayStr;
		}

		let cursor = addDays(input.lastCompletedDate, 1);
		while (cursor < todayStr) {
			if (weekdaySet.has(getIsoWeekday(cursor))) {
				return cursor;
			}
			cursor = addDays(cursor, 1);
		}

		return findNextMatchingWeekday(addDays(todayStr, 1), weekdaySet);
	}

	// DAYS_INTERVAL
	const interval =
		input.frequencyDays !== null && input.frequencyDays > 0 ? input.frequencyDays : 7;

	if (!input.lastCompletedDate) {
		return todayStr;
	}

	return addDays(input.lastCompletedDate, interval);
}

/**
 * Computes the effective next due date accounting for `postponedUntil`, `skippedUntil`, and `pulledToDate`.
 */
export function computeNextDueDate(input: RecurrenceInput, todayStr: string): string {
	const base = computeBaseNextDueDate(input, todayStr);

	if (input.lastCompletedDate === todayStr) {
		return base;
	}

	if (input.pulledToDate === todayStr) {
		return todayStr;
	}

	if (input.postponedUntil && input.postponedUntil > todayStr) {
		return input.postponedUntil;
	}

	if (input.skippedUntil && input.skippedUntil > todayStr && input.skippedUntil > base) {
		return input.skippedUntil;
	}

	if (input.postponedUntil === todayStr) {
		return todayStr;
	}

	return base;
}

/**
 * Computes the date a routine should be deferred until when the user chooses
 * "Skip this occurrence" on `todayStr`.
 */
export function computeSkipUntilDate(
	input: Pick<RecurrenceInput, 'recurrenceType' | 'frequencyDays' | 'targetDaysOfWeek'>,
	todayStr: string
): string {
	if (input.recurrenceType === 'WEEKLY_DAYS') {
		const weekdaySet = new Set(normalizeTargetWeekdays(input.targetDaysOfWeek));
		return findNextMatchingWeekday(addDays(todayStr, 1), weekdaySet);
	}

	const interval =
		input.frequencyDays !== null && input.frequencyDays > 0 ? input.frequencyDays : 7;
	return addDays(todayStr, interval);
}

export function evaluateRoutine(input: RecurrenceInput, todayStr: string): RoutineEvaluation {
	const baseNextDueDate = computeBaseNextDueDate(input, todayStr);

	if (input.lastCompletedDate === todayStr) {
		const daysUntilDue = Math.max(0, diffDays(todayStr, baseNextDueDate));
		return {
			status: 'COMPLETED_TODAY',
			nextDueDate: baseNextDueDate,
			daysOverdue: 0,
			daysUntilDue,
			isDueOrOverdue: false,
			isPulledEarly: false,
			onTimeIfCompletedToday: true
		};
	}

	// Explicitly pulled forward to today by the user (e.g. batching tomorrow's task with today's)
	if (input.pulledToDate === todayStr) {
		return {
			status: 'DUE_TODAY',
			nextDueDate: todayStr,
			daysOverdue: 0,
			daysUntilDue: 0,
			isDueOrOverdue: true,
			isPulledEarly: baseNextDueDate > todayStr,
			onTimeIfCompletedToday: true
		};
	}

	// Explicitly postponed to a future date
	if (input.postponedUntil && input.postponedUntil > todayStr) {
		return {
			status: 'POSTPONED',
			nextDueDate: input.postponedUntil,
			daysOverdue: 0,
			daysUntilDue: diffDays(todayStr, input.postponedUntil),
			isDueOrOverdue: false,
			isPulledEarly: false,
			onTimeIfCompletedToday: true
		};
	}

	// Current occurrence skipped until next cycle
	if (input.skippedUntil && input.skippedUntil > todayStr) {
		const effectiveNext =
			input.skippedUntil > baseNextDueDate ? input.skippedUntil : baseNextDueDate;
		return {
			status: 'UPCOMING',
			nextDueDate: effectiveNext,
			daysOverdue: 0,
			daysUntilDue: diffDays(todayStr, effectiveNext),
			isDueOrOverdue: false,
			isPulledEarly: false,
			onTimeIfCompletedToday: true
		};
	}

	// If postponedUntil is today, treat as DUE_TODAY (on time for the rescheduled day)
	if (input.postponedUntil === todayStr) {
		return {
			status: 'DUE_TODAY',
			nextDueDate: todayStr,
			daysOverdue: 0,
			daysUntilDue: 0,
			isDueOrOverdue: true,
			isPulledEarly: false,
			onTimeIfCompletedToday: true
		};
	}

	if (baseNextDueDate < todayStr) {
		const daysOverdue = diffDays(baseNextDueDate, todayStr);
		return {
			status: 'OVERDUE',
			nextDueDate: baseNextDueDate,
			daysOverdue,
			daysUntilDue: 0,
			isDueOrOverdue: true,
			isPulledEarly: false,
			onTimeIfCompletedToday: false
		};
	}

	if (baseNextDueDate === todayStr) {
		return {
			status: 'DUE_TODAY',
			nextDueDate: baseNextDueDate,
			daysOverdue: 0,
			daysUntilDue: 0,
			isDueOrOverdue: true,
			isPulledEarly: false,
			onTimeIfCompletedToday: true
		};
	}

	return {
		status: 'UPCOMING',
		nextDueDate: baseNextDueDate,
		daysOverdue: 0,
		daysUntilDue: diffDays(todayStr, baseNextDueDate),
		isDueOrOverdue: false,
		isPulledEarly: false,
		onTimeIfCompletedToday: true
	};
}

export function describeRecurrence(
	input: Pick<RecurrenceInput, 'recurrenceType' | 'frequencyDays' | 'targetDaysOfWeek'>
): string {
	if (input.recurrenceType === 'WEEKLY_DAYS') {
		const days = normalizeTargetWeekdays(input.targetDaysOfWeek);
		if (days.length === 7) return 'Every day';
		return `Every ${days.map((d) => WEEKDAY_SHORT[d]).join(', ')}`;
	}

	const n = input.frequencyDays !== null && input.frequencyDays > 0 ? input.frequencyDays : 7;
	if (n === 1) return 'Every day';
	if (n === 7) return 'Every week';
	if (n % 7 === 0) return `Every ${n / 7} weeks`;
	return `Every ${n} days`;
}
