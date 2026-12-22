import { getLocale, type Locale } from '#lib/paraglide/runtime.js';
import * as m from '#lib/paraglide/messages.js';
import { endOfIsoWeek, getMonthYear, parseDateString, startOfIsoWeek } from '#lib/utils/date.js';

const INTL_LOCALES: Record<Locale, string> = {
	en: 'en-US',
	it: 'it-IT',
	fr: 'fr-FR',
	de: 'de-DE',
	es: 'es-ES'
};

export function getIntlLocale(): string {
	return INTL_LOCALES[getLocale()];
}

function capitalizeFirst(value: string): string {
	if (!value) return value;
	return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Formats a 'YYYY-MM-DD' calendar date using the active Paraglide locale.
 */
export function formatLocalizedDate(
	dateStr: string,
	options: Intl.DateTimeFormatOptions,
	capitalize = true
): string {
	const formatted = new Intl.DateTimeFormat(getIntlLocale(), {
		timeZone: 'UTC',
		...options
	}).format(parseDateString(dateStr));
	return capitalize ? capitalizeFirst(formatted) : formatted;
}

/**
 * Formats an ISO timestamp in 24h format using the active Paraglide locale.
 */
export function formatLocalizedDateTime(
	iso: string,
	includeYear = false,
	timeZone?: string
): string {
	return new Intl.DateTimeFormat(getIntlLocale(), {
		day: '2-digit',
		month: 'short',
		...(includeYear ? { year: 'numeric' } : {}),
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
		...(timeZone ? { timeZone } : {})
	}).format(new Date(iso));
}

/**
 * Formats the Calendar toolbar period heading ('Month YYYY' or 'Mon D – D, YYYY').
 */
export function formatCalendarPeriodLabel(view: 'month' | 'week', anchorDate: string): string {
	const locale = getIntlLocale();
	if (view === 'month') {
		const { year, month } = getMonthYear(anchorDate);
		const d = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
		const formatted = new Intl.DateTimeFormat(locale, {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(d);
		return capitalizeFirst(formatted);
	}

	const startStr = startOfIsoWeek(anchorDate);
	const endStr = endOfIsoWeek(anchorDate);
	const s = parseDateString(startStr);
	const e = parseDateString(endStr);
	const sDay = s.getUTCDate();
	const eDay = e.getUTCDate();
	const eYear = e.getUTCFullYear();
	const monthFmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
	const sMonth = monthFmt.format(s);
	const eMonth = monthFmt.format(e);

	if (getLocale() !== 'en') {
		return s.getUTCMonth() === e.getUTCMonth()
			? `${sDay} – ${eDay} ${sMonth} ${eYear}`
			: `${sDay} ${sMonth} – ${eDay} ${eMonth} ${eYear}`;
	}

	return s.getUTCMonth() === e.getUTCMonth()
		? `${sMonth} ${sDay} – ${eDay}, ${eYear}`
		: `${sMonth} ${sDay} – ${eMonth} ${eDay}, ${eYear}`;
}

const WEEKDAY_MSG: Record<number, () => string> = {
	1: () => m.calendar_day_mon(),
	2: () => m.calendar_day_tue(),
	3: () => m.calendar_day_wed(),
	4: () => m.calendar_day_thu(),
	5: () => m.calendar_day_fri(),
	6: () => m.calendar_day_sat(),
	7: () => m.calendar_day_sun()
};

/**
 * Formats a routine recurrence pattern using the active Paraglide locale.
 */
export function formatRecurrenceLabel(input: {
	recurrenceType: 'DAYS_INTERVAL' | 'WEEKLY_DAYS';
	frequencyDays: number | null;
	targetDaysOfWeek: number[] | null;
}): string {
	if (input.recurrenceType === 'WEEKLY_DAYS') {
		const raw = input.targetDaysOfWeek ?? [];
		const valid = Array.from(new Set(raw.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)));
		valid.sort((a, b) => a - b);
		const days = valid.length > 0 ? valid : [1];
		if (days.length === 7) return m.routines_recurrence_every_day();
		return m.routines_recurrence_every_weekdays({
			days: days.map((d) => WEEKDAY_MSG[d]()).join(', ')
		});
	}

	const n = input.frequencyDays !== null && input.frequencyDays > 0 ? input.frequencyDays : 7;
	if (n === 1) return m.routines_recurrence_every_day();
	if (n === 7) return m.routines_recurrence_every_week();
	if (n % 7 === 0) return m.routines_recurrence_every_n_weeks({ count: String(n / 7) });
	return m.routines_recurrence_every_n_days({ count: String(n) });
}
