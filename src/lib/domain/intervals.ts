import { addDays, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';

export interface TimeInterval {
	startAt: Date;
	endAt: Date | null;
}

export interface EpochSpan {
	startMs: number;
	endMs: number;
}

export interface DailyDurationSlice {
	date: string;
	seconds: number;
}

/**
 * Computes the overlap in seconds between a session (using `now` if still active)
 * and the half-open range `[rangeStart, rangeEnd)`.
 */
export function clipSessionSecondsToRange(
	session: TimeInterval,
	rangeStart: Date,
	rangeEnd: Date,
	now: Date = new Date()
): number {
	const effectiveEnd = session.endAt ?? now;
	const startMs = Math.max(session.startAt.getTime(), rangeStart.getTime());
	const endMs = Math.min(effectiveEnd.getTime(), rangeEnd.getTime());
	if (endMs <= startMs) return 0;
	return Math.floor((endMs - startMs) / 1000);
}

/**
 * Merges overlapping or adjacent `[startMs, endMs]` intervals into disjoint sorted spans.
 */
export function mergeTimeIntervals(spans: EpochSpan[]): EpochSpan[] {
	const valid = spans
		.filter((s) => s.endMs > s.startMs)
		.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

	if (valid.length === 0) return [];

	const merged: EpochSpan[] = [{ ...valid[0] }];
	for (let i = 1; i < valid.length; i++) {
		const curr = valid[i];
		const last = merged[merged.length - 1];
		if (curr.startMs <= last.endMs) {
			if (curr.endMs > last.endMs) {
				last.endMs = curr.endMs;
			}
		} else {
			merged.push({ ...curr });
		}
	}

	return merged;
}

/**
 * Computes true wall-clock tracked seconds inside `[rangeStart, rangeEnd)` by merging
 * overlapping concurrent sessions so total time never exceeds real elapsed clock time.
 */
export function computeWallClockSecondsInRange(
	sessions: TimeInterval[],
	rangeStart: Date,
	rangeEnd: Date,
	now: Date = new Date()
): number {
	const rangeStartMs = rangeStart.getTime();
	const rangeEndMs = rangeEnd.getTime();
	if (rangeEndMs <= rangeStartMs) return 0;

	const clipped: EpochSpan[] = [];
	for (const s of sessions) {
		const effectiveEnd = s.endAt ?? now;
		const startMs = Math.max(s.startAt.getTime(), rangeStartMs);
		const endMs = Math.min(effectiveEnd.getTime(), rangeEndMs);
		if (endMs > startMs) {
			clipped.push({ startMs, endMs });
		}
	}

	const merged = mergeTimeIntervals(clipped);
	let totalMs = 0;
	for (const span of merged) {
		totalMs += span.endMs - span.startMs;
	}
	return Math.floor(totalMs / 1000);
}

/**
 * Computes raw attributed seconds (summing concurrent sessions individually) in `[rangeStart, rangeEnd)`.
 */
export function computeRawSecondsInRange(
	sessions: TimeInterval[],
	rangeStart: Date,
	rangeEnd: Date,
	now: Date = new Date()
): number {
	let total = 0;
	for (const s of sessions) {
		total += clipSessionSecondsToRange(s, rangeStart, rangeEnd, now);
	}
	return total;
}

/**
 * Splits a session across local midnight boundaries in the user's timezone.
 */
export function splitSessionByDay(
	session: TimeInterval,
	timeZone: string = 'Europe/Rome',
	now: Date = new Date()
): DailyDurationSlice[] {
	const effectiveEnd = session.endAt ?? now;
	if (effectiveEnd.getTime() <= session.startAt.getTime()) {
		return [];
	}

	const slices: DailyDurationSlice[] = [];
	let currentDateStr = toLocalDateString(session.startAt, timeZone);
	const endDateStr = toLocalDateString(effectiveEnd, timeZone);

	// Guard against pathological multi-day intervals (cap a single session at 3 calendar days)
	const MAX_SESSION_SPLIT_DAYS = 3;
	let safety = 0;
	while (currentDateStr <= endDateStr && safety < MAX_SESSION_SPLIT_DAYS) {
		const dayStartUtc = zonedDateTimeToUtc(currentDateStr, 0, 0, 0, timeZone);
		const nextDateStr = addDays(currentDateStr, 1);
		const nextDayStartUtc = zonedDateTimeToUtc(nextDateStr, 0, 0, 0, timeZone);

		const seconds = clipSessionSecondsToRange(
			{ startAt: session.startAt, endAt: effectiveEnd },
			dayStartUtc,
			nextDayStartUtc,
			effectiveEnd
		);

		if (seconds > 0) {
			slices.push({ date: currentDateStr, seconds });
		}

		currentDateStr = nextDateStr;
		safety++;
	}

	return slices;
}
