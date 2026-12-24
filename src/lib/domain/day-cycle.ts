import { addDays, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';
import { parseTimeToMinutes } from './budget.js';

export interface ActiveDayCycle {
	/** Real wall-clock calendar date in user's timezone (YYYY-MM-DD). */
	calendarDateStr: string;
	/** Logical active day date currently being lived (may be yesterday during late night). */
	activeDateStr: string;
	/** Current local wall-clock time ('HH:MM'). */
	currentTimeHHMM: string;
	/** Minutes since midnight when a new active day begins (0 = midnight, e.g. 360 = 06:00). */
	rolloverMinutes: number;
	/** Formatted rollover time ('HH:MM'). */
	rolloverHHMM: string;
	/** True when the user is currently in the post-midnight tail of their active day. */
	isAfterMidnightNow: boolean;
	/** Current time expressed as minutes elapsed since rolloverMinutes (0..1439). */
	currentDayOffsetMinutes: number;
	/** UTC start of the active 24h view window (for Today budget continuity past midnight). */
	activeWindowStartUtc: Date;
	/** UTC end of the active 24h view window. */
	activeWindowEndUtc: Date;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
	const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
	const h = Math.floor(normalized / 60);
	const m = normalized % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getLocalTimeHHMM(date: Date, timeZone: string): string {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(date);
}

/**
 * Computes when the user's logical active day rolls over (in minutes since midnight).
 *
 * - If bedtime is before wake time (overnight schedule, e.g. wake 13:00 -> bed 04:00,
 *   or wake 08:00 -> bed 00:30), the active day rolls over during sleep:
 *   `bedTime + min(120m, sleepSpan / 2)` (e.g. bed 04:00, wake 13:00 -> rollover 06:00).
 * - Otherwise (standard pre-midnight bedtime, e.g. wake 08:00 -> bed 23:00),
 *   rollover is 0 (00:00).
 */
export function computeDayRolloverMinutes(wakeTime: string, bedTime: string): number {
	const wakeMin = parseTimeToMinutes(wakeTime, 8 * 60);
	const bedMin = parseTimeToMinutes(bedTime, 23 * 60);

	if (bedMin < wakeMin) {
		const sleepSpan = wakeMin - bedMin;
		const buffer = Math.min(120, Math.floor(sleepSpan / 2));
		return (bedMin + buffer) % 1440;
	}

	return 0;
}

/**
 * Maps an 'HH:MM' wall-clock time to minutes elapsed since `rolloverMinutes` (0..1439).
 * Used to sort scheduled items in the order the user actually experiences their day.
 */
export function getDayCycleOffsetMinutes(hhmm: string, rolloverMinutes: number): number {
	const mins = parseTimeToMinutes(hhmm, 0);
	const rollover = ((Math.round(rolloverMinutes) % 1440) + 1440) % 1440;
	return (mins - rollover + 1440) % 1440;
}

/**
 * Returns true if `hhmm` falls in the post-midnight tail (00:00 .. rollover-1) of an overnight day cycle.
 */
export function isAfterMidnightInDayCycle(hhmm: string, rolloverMinutes: number): boolean {
	if (rolloverMinutes <= 0) return false;
	const mins = parseTimeToMinutes(hhmm, 0);
	return mins < rolloverMinutes;
}

/**
 * Resolves the user's active logical day view based on their schedule.
 * Note: This is strictly for Today / Routines active-day view & ordering.
 * Analytics and calendar history always use real UTC/calendar timestamps.
 */
export function resolveActiveDay(
	now: Date,
	timeZone: string,
	wakeTime: string,
	bedTime: string
): ActiveDayCycle {
	const calendarDateStr = toLocalDateString(now, timeZone);
	const currentTimeHHMM = getLocalTimeHHMM(now, timeZone);
	const rolloverMinutes = computeDayRolloverMinutes(wakeTime, bedTime);
	const rolloverHHMM = formatMinutesToHHMM(rolloverMinutes);
	const currentMinutes = parseTimeToMinutes(currentTimeHHMM, 0);

	const isAfterMidnightNow = rolloverMinutes > 0 && currentMinutes < rolloverMinutes;
	const activeDateStr = isAfterMidnightNow ? addDays(calendarDateStr, -1) : calendarDateStr;
	const currentDayOffsetMinutes = getDayCycleOffsetMinutes(currentTimeHHMM, rolloverMinutes);

	const rolloverHour = Math.floor(rolloverMinutes / 60);
	const rolloverMin = rolloverMinutes % 60;
	const activeWindowStartUtc = zonedDateTimeToUtc(
		activeDateStr,
		rolloverHour,
		rolloverMin,
		0,
		timeZone
	);
	const activeWindowEndUtc = zonedDateTimeToUtc(
		addDays(activeDateStr, 1),
		rolloverHour,
		rolloverMin,
		0,
		timeZone
	);

	return {
		calendarDateStr,
		activeDateStr,
		currentTimeHHMM,
		rolloverMinutes,
		rolloverHHMM,
		isAfterMidnightNow,
		currentDayOffsetMinutes,
		activeWindowStartUtc,
		activeWindowEndUtc
	};
}
