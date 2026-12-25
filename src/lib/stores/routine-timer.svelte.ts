import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import { computeTimerSnapshot, toEpochMs, type TimerStatus } from '#lib/domain/timer.js';
import type { RoutineTimerMode } from '#lib/server/db/schema.js';
import type {
	ActiveRoutineTimerView,
	RoutineTimerCommand
} from '#lib/server/services/routine-timer.service.js';
import { postJson, toastWithUndo } from '#lib/client/toast.js';
import { liveClock } from './clock.svelte.js';
import { timerFlow } from './timer-flow.svelte.js';

export type RoutineTimerStatus = TimerStatus;

export interface RoutineTimerTarget {
	id: string;
	name: string;
	sessionGroup: string;
	description: string | null;
	focusLevel: FocusLevel;
	estimatedMinutes: number;
	activityId: string | null;
	activityName: string | null;
	checklistItems: Array<{ id: string; label: string; sortOrder: number }>;
}

class RoutineTimerStore {
	busyRoutineId = $state<string | null>(null);

	/** Live DB-backed active routine timers straight from layout data. */
	get activeTimers(): ActiveRoutineTimerView[] {
		return (page.data.activeRoutineTimers as ActiveRoutineTimerView[] | undefined) ?? [];
	}

	getTimer(routineId: string): ActiveRoutineTimerView | null {
		return this.activeTimers.find((t) => t.routineId === routineId) ?? null;
	}

	isActive(routineId: string): boolean {
		return this.getTimer(routineId) !== null;
	}

	getSnapshot(timer: ActiveRoutineTimerView, nowMs?: number) {
		const isRunning = timer.segmentStartedAt !== null;
		return computeTimerSnapshot({
			mode: timer.mode,
			accumulatedSeconds: timer.accumulatedSeconds,
			segmentStartedAtMs: toEpochMs(timer.segmentStartedAt),
			targetSeconds: timer.targetSeconds,
			nowMs: isRunning ? (nowMs ?? liveClock.nowMs) : 0
		});
	}

	getElapsedSeconds(timer: ActiveRoutineTimerView, nowMs?: number): number {
		return this.getSnapshot(timer, nowMs).elapsedSeconds;
	}

	getRemainingSeconds(timer: ActiveRoutineTimerView, nowMs?: number): number {
		if (timer.mode !== 'countdown') return 0;
		return this.getSnapshot(timer, nowMs).remainingSeconds;
	}

	getStatus(timer: ActiveRoutineTimerView, nowMs?: number): RoutineTimerStatus {
		return this.getSnapshot(timer, nowMs).status;
	}

	private async sendCommand(routineId: string, cmd: RoutineTimerCommand): Promise<boolean> {
		if (this.busyRoutineId) return false;
		this.busyRoutineId = routineId;
		try {
			const res = await fetch(`/api/routine-timers/${routineId}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(cmd)
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				toast.error(String(err.error ?? m.routine_timer_update_error()));
				return false;
			}
			await invalidateAll();
			return true;
		} catch {
			toast.error(m.routine_timer_update_error());
			return false;
		} finally {
			this.busyRoutineId = null;
		}
	}

	async start(
		routine: RoutineTimerTarget,
		opts: { mode: RoutineTimerMode; targetMinutes?: number; checkedItemIds?: string[] }
	): Promise<boolean> {
		const existing = this.getTimer(routine.id);
		if (existing) {
			if (existing.mode !== opts.mode || opts.targetMinutes) {
				await this.sendCommand(routine.id, {
					action: 'set_mode',
					mode: opts.mode,
					targetMinutes: opts.targetMinutes
				});
			}
			if (existing.segmentStartedAt === null) {
				await this.resume(routine.id);
			}
			return true;
		}

		let started = false;
		await timerFlow.requestStartRoutine({
			routineId: routine.id,
			routineName: routine.name,
			focusLevel: routine.focusLevel,
			onProceed: async () => {
				const ok = await this.sendCommand(routine.id, {
					action: 'start',
					mode: opts.mode,
					targetMinutes: opts.targetMinutes,
					checkedItemIds: opts.checkedItemIds
				});
				if (ok) {
					started = true;
					toast.success(m.routine_timer_tracking_toast({ name: routine.name }));
				}
			}
		});
		return started;
	}

	async setModeForRoutine(
		routineId: string,
		mode: RoutineTimerMode,
		targetMinutes?: number,
		resetFromNow?: boolean
	): Promise<boolean> {
		return this.sendCommand(routineId, { action: 'set_mode', mode, targetMinutes, resetFromNow });
	}

	async pause(routineId: string) {
		await this.sendCommand(routineId, { action: 'pause' });
	}

	async resume(routineId: string) {
		const active = this.getTimer(routineId);
		if (!active) {
			await this.sendCommand(routineId, { action: 'resume' });
			return;
		}
		await timerFlow.requestStartRoutine({
			routineId: active.routineId,
			routineName: active.routineName,
			focusLevel: active.focusLevel,
			onProceed: async () => {
				await this.sendCommand(routineId, { action: 'resume' });
			}
		});
	}

	async extendCountdown(routineId: string, extraMinutes = 5) {
		await this.sendCommand(routineId, { action: 'extend', extraMinutes });
	}

	async reset(routineId: string) {
		await this.sendCommand(routineId, { action: 'reset' });
	}

	async discard(routineId: string): Promise<boolean> {
		return this.sendCommand(routineId, { action: 'discard' });
	}

	/** Toggles a checklist item directly on an active DB-backed routine timer. */
	toggleStepForRoutine(routineId: string, stepId: string, checked: boolean) {
		const active = this.getTimer(routineId);
		if (!active) return;
		void this.sendCommand(routineId, { action: 'toggle_step', stepId, checked });
	}

	async complete(
		routineId: string,
		overrideDurationSeconds?: number,
		fallback?: { name: string; estimatedMinutes: number }
	): Promise<boolean> {
		if (this.busyRoutineId) return false;
		const active = this.getTimer(routineId);
		const name = active?.routineName ?? fallback?.name ?? m.active_sessions_routine_badge();
		const estMin = active?.estimatedMinutes ?? fallback?.estimatedMinutes ?? 5;

		const elapsed = active ? this.getElapsedSeconds(active, Date.now()) : 0;
		const actualDurationSeconds =
			overrideDurationSeconds && overrideDurationSeconds > 0
				? Math.round(overrideDurationSeconds)
				: elapsed > 0
					? elapsed
					: Math.max(1, estMin) * 60;

		this.busyRoutineId = routineId;
		try {
			const res = await fetch(`/api/routines/${routineId}/complete`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ actualDurationSeconds })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				toast.error(String(err.error ?? m.routines_complete_error()));
				return false;
			}
			await invalidateAll();
			toastWithUndo(
				m.routines_completed_toast({ name }),
				() => postJson(`/api/routines/${routineId}/undo`),
				{ undoSuccessMessage: m.routines_undid_toast({ name }) }
			);
			return true;
		} catch {
			toast.error(m.routines_complete_error());
			return false;
		} finally {
			this.busyRoutineId = null;
		}
	}
}

export const routineTimer = new RoutineTimerStore();
