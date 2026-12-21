/**
 * Timezone-safe calendar date helpers operating strictly on 'YYYY-MM-DD' strings
 * to avoid UTC midnight off-by-one bugs.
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
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: safeTz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date);

	const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
	const month = parts.find((p) => p.type === 'month')?.value ?? '01';
	const day = parts.find((p) => p.type === 'day')?.value ?? '01';
	return `${year}-${month}-${day}`;
}

export function parseDateString(dateStr: string): Date {
	const [y, m, d] = dateStr.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

export function formatUtcDate(date: Date): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, '0');
	const d = String(date.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, days: number): string {
	const d = parseDateString(dateStr);
	d.setUTCDate(d.getUTCDate() + days);
	return formatUtcDate(d);
}

export function diffDays(fromDateStr: string, toDateStr: string): number {
	const a = parseDateString(fromDateStr).getTime();
	const b = parseDateString(toDateStr).getTime();
	return Math.round((b - a) / 86_400_000);
}

/** ISO weekday: 1 = Monday ... 7 = Sunday */
export function getIsoWeekday(dateStr: string): number {
	const day = parseDateString(dateStr).getUTCDay();
	return day === 0 ? 7 : day;
}

export function startOfIsoWeek(dateStr: string): string {
	const wd = getIsoWeekday(dateStr);
	return addDays(dateStr, -(wd - 1));
}

export function endOfIsoWeek(dateStr: string): string {
	const wd = getIsoWeekday(dateStr);
	return addDays(dateStr, 7 - wd);
}

export function startOfMonth(year: number, month: number): string {
	return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function endOfMonth(year: number, month: number): string {
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function getMonthYear(dateStr: string): { year: number; month: number } {
	const [year, month] = dateStr.split('-').map(Number);
	return { year, month };
}

/**
 * Adds a positive number of minutes to an `HH:MM` clock string, wrapping cleanly past 24:00.
 * Returns `null` if time or duration is missing/invalid.
 */
export function addMinutesToHm(
	timeHm: string | null | undefined,
	minutes: number | null | undefined
): string | null {
	if (!timeHm || !minutes || minutes <= 0) return null;
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeHm.trim());
	if (!match) return null;
	const total = (Number(match[1]) * 60 + Number(match[2]) + Math.round(minutes)) % 1440;
	const normalized = total < 0 ? total + 1440 : total;
	const h = Math.floor(normalized / 60);
	const m = normalized % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getTimeZoneOffsetMs(utcMs: number, formatter: Intl.DateTimeFormat): number {
	const formatted = formatter.formatToParts(new Date(utcMs));
	const get = (type: string) => Number(formatted.find((p) => p.type === type)?.value ?? 0);
	const tzAsUtc = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second')
	);
	return tzAsUtc - utcMs;
}

/**
 * Returns the UTC Date corresponding to `YYYY-MM-DD HH:mm:ss` in the given IANA timezone.
 * Uses a two-pass offset refinement so DST transitions (including UTC+ midnights) stay exact.
 */
export function zonedDateTimeToUtc(
	dateStr: string,
	hours: number,
	minutes: number,
	seconds: number,
	timeZone: string = 'Europe/Rome'
): Date {
	const [year, month, day] = dateStr.split('-').map(Number);
	const safeTz = resolveSafeTimeZone(timeZone);
	const formatter = new Intl.DateTimeFormat('en-US', {
		timeZone: safeTz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	});

	// Initial guess treating local components as UTC, then refine offset at the resulting instant.
	const utcGuess = Date.UTC(year, month - 1, day, hours, minutes, seconds);
	const offset1 = getTimeZoneOffsetMs(utcGuess, formatter);
	const pass1 = utcGuess - offset1;
	const offset2 = getTimeZoneOffsetMs(pass1, formatter);
	if (offset2 === offset1) {
		return new Date(pass1);
	}
	return new Date(utcGuess - offset2);
}
