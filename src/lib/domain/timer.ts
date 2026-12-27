export type TimerMode = 'stopwatch' | 'countdown';
export type TimerStatus = 'running' | 'paused' | 'completed';

export interface TimerSnapshotInput {
	mode: TimerMode;
	accumulatedSeconds: number;
	segmentStartedAtMs: number | null;
	targetSeconds: number;
	nowMs: number;
}

export interface TimerSnapshot {
	elapsedSeconds: number;
	remainingSeconds: number;
	progressPercent: number;
	status: TimerStatus;
}

export interface CountdownSnapshotInput {
	endAtMs: number;
	totalSeconds: number;
	nowMs: number;
}

export interface CountdownSnapshot {
	remainingSeconds: number;
	progressPercent: number;
	status: 'running' | 'completed';
}

export function toEpochMs(value: string | number | Date | null | undefined): number | null {
	if (value === null || value === undefined) return null;
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
	return Number.isFinite(ms) ? ms : null;
}

export function computeElapsedSeconds(
	accumulatedSeconds: number,
	segmentStartedAtMs: number | null,
	nowMs: number
): number {
	const base = Math.max(0, Math.floor(accumulatedSeconds));
	if (segmentStartedAtMs === null) return base;
	const live = Math.max(0, Math.floor((nowMs - segmentStartedAtMs) / 1000));
	return base + live;
}

export function computeTimerSnapshot(input: TimerSnapshotInput): TimerSnapshot {
	const target = Math.max(0, Math.floor(input.targetSeconds));
	const elapsedSeconds = computeElapsedSeconds(
		input.accumulatedSeconds,
		input.segmentStartedAtMs,
		input.nowMs
	);
	const remainingSeconds = Math.max(0, target - elapsedSeconds);
	const progressPercent =
		target > 0 ? Math.min(100, Math.round((elapsedSeconds / target) * 100)) : 0;

	let status: TimerStatus;
	if (input.mode === 'countdown' && target > 0 && elapsedSeconds >= target) {
		status = 'completed';
	} else {
		status = input.segmentStartedAtMs !== null ? 'running' : 'paused';
	}

	return { elapsedSeconds, remainingSeconds, progressPercent, status };
}

export function computeCountdownSnapshot(input: CountdownSnapshotInput): CountdownSnapshot {
	const total = Math.max(1, Math.floor(input.totalSeconds));
	const remainingSeconds = Math.max(0, Math.ceil((input.endAtMs - input.nowMs) / 1000));
	const progressPercent = Math.min(
		100,
		Math.max(0, Math.round(((total - remainingSeconds) / total) * 100))
	);
	const status = input.endAtMs > input.nowMs ? 'running' : 'completed';
	return { remainingSeconds, progressPercent, status };
}

export const FORGOTTEN_TIMER_THRESHOLD_SECONDS = 8 * 60 * 60;

/**
 * Computes how many Pomodoro focus cycles cover a planned task duration
 * (e.g. 120m task with 25m focus + 5m break = 4 cycles; 120m with 50m + 10m = 2 cycles).
 * Returns `null` when the task has no estimated duration (open-ended Pomodoro).
 */
export function computePomodoroCycles(
	estimatedMinutes: number | null | undefined,
	workMinutes: number,
	breakMinutes: number
): number | null {
	if (!estimatedMinutes || !Number.isFinite(estimatedMinutes) || estimatedMinutes <= 0) {
		return null;
	}
	const block = Math.max(1, Math.round(workMinutes) + Math.max(0, Math.round(breakMinutes)));
	return Math.max(1, Math.round(estimatedMinutes / block));
}

export function isTimerForgotten(
	elapsedSeconds: number,
	thresholdSeconds = FORGOTTEN_TIMER_THRESHOLD_SECONDS
): boolean {
	return Number.isFinite(elapsedSeconds) && elapsedSeconds >= thresholdSeconds;
}

/**
 * Clamps a user-supplied override end timestamp safely within `[segmentStartAtMs, nowMs]`
 * so corrected forgotten sessions can never be negative or end in the future.
 */
export function clampOverrideEndAt(
	segmentStartAtMs: number,
	overrideEndAtMs: number,
	nowMs: number
): Date {
	const upper = Math.max(segmentStartAtMs, nowMs);
	const clamped = Math.max(segmentStartAtMs, Math.min(upper, overrideEndAtMs));
	return new Date(clamped);
}

export interface CompletionTrackerItem {
	key: string;
	remainingSeconds: number;
	overdueSeconds?: number;
}

/**
 * Tracks live countdown keys so completion alerts fire reliably even after
 * background-tab timer throttling, without spamming for timers already expired
 * before the page was opened.
 */
export function createCompletionTracker() {
	const seenRunning = new Set<string>();
	const notified = new Set<string>();

	return {
		evaluate(items: CompletionTrackerItem[]): string[] {
			const liveKeys = new Set(items.map((item) => item.key));
			for (const key of seenRunning) {
				if (!liveKeys.has(key)) seenRunning.delete(key);
			}
			for (const key of notified) {
				if (!liveKeys.has(key)) notified.delete(key);
			}

			const triggered: string[] = [];
			for (const item of items) {
				if (item.remainingSeconds > 0) {
					seenRunning.add(item.key);
					continue;
				}
				if (notified.has(item.key)) continue;
				notified.add(item.key);
				if (seenRunning.has(item.key) || (item.overdueSeconds ?? Number.POSITIVE_INFINITY) < 5) {
					triggered.push(item.key);
				}
			}
			return triggered;
		}
	};
}
