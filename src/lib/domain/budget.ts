import type { FocusLevel } from '#lib/domain/focus.js';

export interface CommittedBudgetItem {
	minutes: number;
	focusLevel: FocusLevel;
	completed?: boolean;
}

export type DayPaceStatus = 'IDLE' | 'ALL_DONE' | 'AHEAD' | 'ON_TRACK' | 'BEHIND' | 'OVERBOOKED';

export interface DailyBudgetInput {
	wakeTime: string; // 'HH:MM'
	bedTime: string; // 'HH:MM'
	effectiveWakeTime?: string | null; // actual logged wake time today, if available
	currentTimeHHMM?: string; // local wall-clock 'HH:MM'
	rolloverMinutes?: number; // day-cycle rollover offset in minutes since midnight
	sleepTargetMinutes: number;
	loggedSleepMinutes: number | null;
	trackedWallClockSeconds: number;
	trackedRawSeconds: number;
	committedItems: CommittedBudgetItem[];
}

export interface DailyBudgetResult {
	sleepMinutes: number;
	sleepTargetMinutes: number;
	isSleepLogged: boolean;
	effectiveWakeTime: string;
	wakingBudgetMinutes: number;
	wakingElapsedMinutes: number;
	wakingRemainingMinutes: number;
	dayElapsedPercent: number;
	plannedTotalMinutes: number;
	plannedCompletedMinutes: number;
	plannedRemainingMinutes: number;
	plannedByFocus: Record<FocusLevel, number>;
	completedItemCount: number;
	totalItemCount: number;
	taskCompletionPercent: number;
	trackedWallClockMinutes: number;
	trackedRawMinutes: number;
	multitaskedBonusMinutes: number;
	remainingFreeMinutes: number;
	remainingTrulyFreeMinutes: number;
	remainingOverbookedMinutes: number;
	overbookedMinutes: number;
	utilizationPercent: number;
	remainingLoadPercent: number;
	paceStatus: DayPaceStatus;
}

/**
 * Parses an `'HH:MM'` string into minutes since midnight (`0..1439`).
 * Returns `fallback` when malformed.
 */
export function parseTimeToMinutes(hhmm: string, fallback: number): number {
	const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
	if (!match) return fallback;
	const h = Number(match[1]);
	const m = Number(match[2]);
	if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
	return h * 60 + m;
}

/**
 * Computes overnight or same-day duration in minutes between two `'HH:MM'` times.
 * Example: `23:30` -> `07:30` returns `480` (8h). `08:00` -> `23:30` returns `930` (15h 30m).
 */
export function computeClockSpanMinutes(startHHMM: string, endHHMM: string): number {
	const start = parseTimeToMinutes(startHHMM, 0);
	const end = parseTimeToMinutes(endHHMM, 0);
	const diff = (end - start + 1440) % 1440;
	return diff === 0 ? 1440 : diff;
}

function circularOffset(hhmm: string, rolloverMinutes: number): number {
	const mins = parseTimeToMinutes(hhmm, 0);
	const rollover = ((Math.round(rolloverMinutes) % 1440) + 1440) % 1440;
	return (mins - rollover + 1440) % 1440;
}

/**
 * Computes daily waking capacity, real-time day pacing (elapsed vs remaining waking time),
 * scheduled task completion progress, remaining free space until bedtime, and focus workload.
 */
export function computeDailyBudget(input: DailyBudgetInput): DailyBudgetResult {
	const isSleepLogged = input.loggedSleepMinutes !== null && input.loggedSleepMinutes > 0;
	const sleepMinutes = isSleepLogged
		? Math.min(1440, Math.max(0, Math.round(input.loggedSleepMinutes!)))
		: Math.min(1440, Math.max(0, Math.round(input.sleepTargetMinutes)));

	const effectiveWakeTime = input.effectiveWakeTime?.trim() || input.wakeTime;
	const scheduledWaking = computeClockSpanMinutes(effectiveWakeTime, input.bedTime);
	const wakingBudgetMinutes = isSleepLogged
		? Math.max(60, 1440 - sleepMinutes)
		: Math.max(60, scheduledWaking);

	const plannedByFocus: Record<FocusLevel, number> = {
		HIGH: 0,
		MEDIUM: 0,
		LOW: 0
	};

	let plannedTotalMinutes = 0;
	let plannedCompletedMinutes = 0;
	let plannedRemainingMinutes = 0;
	let completedItemCount = 0;
	const totalItemCount = input.committedItems.length;

	for (const item of input.committedItems) {
		const mins = Math.max(0, Math.round(item.minutes));
		plannedTotalMinutes += mins;
		plannedByFocus[item.focusLevel] += mins;
		if (item.completed) {
			plannedCompletedMinutes += mins;
			completedItemCount += 1;
		} else {
			plannedRemainingMinutes += mins;
		}
	}

	const trackedWallClockMinutes = Math.round(input.trackedWallClockSeconds / 60);
	const trackedRawMinutes = Math.round(input.trackedRawSeconds / 60);
	const multitaskedBonusMinutes = Math.max(0, trackedRawMinutes - trackedWallClockMinutes);

	// Real-time waking window elapsed & remaining calculation
	const wakingSpanForClock = Math.max(60, scheduledWaking);
	let wakingElapsedMinutes = 0;
	let wakingRemainingMinutes = wakingSpanForClock;
	let dayElapsedPercent = 0;

	if (input.currentTimeHHMM) {
		const rollover = input.rolloverMinutes ?? 0;
		const wakeOff = circularOffset(effectiveWakeTime, rollover);
		const nowOff = circularOffset(input.currentTimeHHMM, rollover);
		const rawElapsed = nowOff - wakeOff;
		wakingElapsedMinutes = Math.max(0, Math.min(wakingSpanForClock, rawElapsed));
		wakingRemainingMinutes = Math.max(0, wakingSpanForClock - wakingElapsedMinutes);
		dayElapsedPercent = Math.min(
			100,
			Math.max(0, Math.round((wakingElapsedMinutes / wakingSpanForClock) * 100))
		);
	}

	// Task completion progress (% of estimated workload done, falling back to item count)
	const taskCompletionPercent =
		plannedTotalMinutes > 0
			? Math.min(100, Math.round((plannedCompletedMinutes / plannedTotalMinutes) * 100))
			: totalItemCount > 0
				? Math.min(100, Math.round((completedItemCount / totalItemCount) * 100))
				: 0;

	// Remaining time budget relative to waking time left until bedtime
	const remainingTrulyFreeMinutes = Math.max(0, wakingRemainingMinutes - plannedRemainingMinutes);
	const remainingOverbookedMinutes = Math.max(0, plannedRemainingMinutes - wakingRemainingMinutes);
	const remainingLoadPercent =
		wakingRemainingMinutes > 0
			? Math.min(100, Math.round((plannedRemainingMinutes / wakingRemainingMinutes) * 100))
			: plannedRemainingMinutes > 0
				? 100
				: 0;

	// Overall full-day load metrics (preserved for backward compatibility)
	const occupiedMinutes = trackedWallClockMinutes + plannedRemainingMinutes;
	const effectiveLoad = Math.max(plannedTotalMinutes, occupiedMinutes);
	const remainingFreeMinutes = Math.max(0, wakingBudgetMinutes - effectiveLoad);
	const overbookedMinutes = Math.max(0, effectiveLoad - wakingBudgetMinutes);
	const utilizationPercent = Math.min(
		100,
		Math.round((effectiveLoad / Math.max(1, wakingBudgetMinutes)) * 100)
	);

	// Pacing status comparing task progress vs elapsed day
	let paceStatus: DayPaceStatus;
	if (totalItemCount === 0) {
		paceStatus = 'IDLE';
	} else if (completedItemCount === totalItemCount) {
		paceStatus = 'ALL_DONE';
	} else if (remainingOverbookedMinutes > 0) {
		paceStatus = 'OVERBOOKED';
	} else if (taskCompletionPercent >= dayElapsedPercent + 10) {
		paceStatus = 'AHEAD';
	} else if (taskCompletionPercent + 12 < dayElapsedPercent) {
		paceStatus = 'BEHIND';
	} else {
		paceStatus = 'ON_TRACK';
	}

	return {
		sleepMinutes,
		sleepTargetMinutes: input.sleepTargetMinutes,
		isSleepLogged,
		effectiveWakeTime,
		wakingBudgetMinutes,
		wakingElapsedMinutes,
		wakingRemainingMinutes,
		dayElapsedPercent,
		plannedTotalMinutes,
		plannedCompletedMinutes,
		plannedRemainingMinutes,
		plannedByFocus,
		completedItemCount,
		totalItemCount,
		taskCompletionPercent,
		trackedWallClockMinutes,
		trackedRawMinutes,
		multitaskedBonusMinutes,
		remainingFreeMinutes,
		remainingTrulyFreeMinutes,
		remainingOverbookedMinutes,
		overbookedMinutes,
		utilizationPercent,
		remainingLoadPercent,
		paceStatus
	};
}
