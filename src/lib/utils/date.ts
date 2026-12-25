import {
	CalendarDate,
	CalendarDateTime,
	endOfMonth as endOfMonthCalendar,
	endOfWeek,
	fromDate,
	parseDate,
	startOfWeek,
	toCalendarDate,
	toZoned
} from '@internationalized/date';

/**
 * Timezone-safe calendar date helpers operating strictly on 'YYYY-MM-DD' strings,
 * backed by `@internationalized/date` for DST- and calendar-safe arithmetic.
 */

export function resolveSafeTimeZone(timeZone: string | null | undefined): string {
	if (!timeZone) return 'Europe/Rome';
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
		return timeZone;
	} catch {
		return 'Europe/Rome';
	}
}

export function toLocalDateString(date: Date, timeZone: string = 'Europe/Rome'): string {
	const safeTz = resolveSafeTimeZone(timeZone);
	return toCalendarDate(fromDate(date, safeTz)).toString();
}

export function parseDateString(dateStr: string): Date {
	const d = parseDate(dateStr);
	return new Date(Date.UTC(d.year, d.month - 1, d.day, 12, 0, 0));
}

export function formatUtcDate(date: Date): string {
	return toCalendarDate(fromDate(date, 'UTC')).toString();
}

export function addDays(dateStr: string, days: number): string {
	return parseDate(dateStr).add({ days }).toString();
}

export function diffDays(fromDateStr: string, toDateStr: string): number {
	const a = parseDate(fromDateStr).toDate('UTC').getTime();
	const b = parseDate(toDateStr).toDate('UTC').getTime();
	return Math.round((b - a) / 86_400_000);
}

/** ISO weekday: 1 = Monday ... 7 = Sunday */
export function getIsoWeekday(dateStr: string): number {
	const day = parseDate(dateStr).toDate('UTC').getUTCDay();
	return day === 0 ? 7 : day;
}

export function startOfIsoWeek(dateStr: string): string {
	return startOfWeek(parseDate(dateStr), 'en-GB').toString();
}

export function endOfIsoWeek(dateStr: string): string {
	return endOfWeek(parseDate(dateStr), 'en-GB').toString();
}

export function startOfMonth(year: number, month: number): string {
	return new CalendarDate(year, month, 1).toString();
}

export function endOfMonth(year: number, month: number): string {
	return endOfMonthCalendar(new CalendarDate(year, month, 1)).toString();
}

export function getMonthYear(dateStr: string): { year: number; month: number } {
	const d = parseDate(dateStr);
	return { year: d.year, month: d.month };
}

/**
 * Parses an `'HH:MM'` (or `'H:MM'`) string into minutes since midnight (`0..1439`).
 * Returns `null` when missing or malformed.
 */
export function parseHmToMinutes(hm: string | null | undefined): number | null {
	if (!hm) return null;
	const match = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
	if (!match) return null;
	const h = Number(match[1]);
	const m = Number(match[2]);
	if (h < 0 || h > 23 || m < 0 || m > 59) return null;
	return h * 60 + m;
}

/**
 * Formats minutes since midnight as `'HH:MM'`, wrapping cleanly modulo 24h.
 */
export function formatMinutesToHm(totalMinutes: number): string {
	const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
	const h = Math.floor(normalized / 60);
	const m = normalized % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Adds a positive number of minutes to an `HH:MM` clock string, wrapping cleanly past 24:00.
 * Returns `null` if time or duration is missing/invalid.
 */
export function addMinutesToHm(
	timeHm: string | null | undefined,
	minutes: number | null | undefined
): string | null {
	if (!minutes || minutes <= 0) return null;
	const base = parseHmToMinutes(timeHm);
	if (base === null) return null;
	return formatMinutesToHm(base + minutes);
}

/**
 * Formats a `Date` as local `'HH:MM'` (24h) in the given IANA timezone.
 */
export function formatLocalTimeHm(date: Date, timeZone: string = 'Europe/Rome'): string {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone: resolveSafeTimeZone(timeZone),
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(date);
}

/**
 * Returns the UTC Date corresponding to `YYYY-MM-DD HH:mm:ss` in the given IANA timezone.
 */
export function zonedDateTimeToUtc(
	dateStr: string,
	hours: number,
	minutes: number,
	seconds: number,
	timeZone: string = 'Europe/Rome'
): Date {
	const d = parseDate(dateStr);
	const safeTz = resolveSafeTimeZone(timeZone);
	return toZoned(
		new CalendarDateTime(d.year, d.month, d.day, hours, minutes, seconds),
		safeTz
	).toDate();
}
