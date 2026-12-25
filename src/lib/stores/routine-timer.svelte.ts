import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import type { RoutineTimerMode } from '#lib/server/db/schema.js';
import type {
	ActiveRoutineTimerView,
	RoutineTimerCommand
} from '#lib/server/services/routine-timer.service.js';
import type { RoutineView } from '#lib/server/services/routine.service.js';
import { postJson, toastWithUndo } from '#lib/client/toast.js';
import { computeTimerSnapshot, toEpochMs, type TimerStatus } from '#lib/domain/timer.js';
import { liveClock } from './clock.svelte.js';
import { timerFlow } from './timer-flow.svelte.js';

export type RoutineTimerStatus = TimerStatus;

export interface RoutineTimerMeta {
	id: string;
	name: string;
	sessionGroup: string;
	description: string | null;
	focusLevel: FocusLevel;
	categoryName: string | null;
	categoryColor: string;
	estimatedMinutes: number;
	activityId: string | null;
	activityName: string | null;
	checklistItems: Array<{ id: string; label: string; sortOrder: number }>;
}

class RoutineTimerStore {
	open = $state(false);
	selectedRoutineId = $state<string | null>(null);
	draftRoutine = $state<RoutineTimerMeta | null>(null);
	draftMode = $state<RoutineTimerMode>('stopwatch');
	draftCheckedIds = $state<string[]>([]);
	busyRoutineId = $state<string | null>(null);

	/** Live DB-backed active routine timers directly from SvelteKit's reactive layout data. */
	get activeTimers(): ActiveRoutineTimerView[] {
		return (page.data.activeRoutineTimers as ActiveRoutineTimerView[] | undefined) ?? [];
	}

	get selectedActiveTimer(): ActiveRoutineTimerView | null {
		if (!this.selectedRoutineId) return null;
		return this.activeTimers.find((t) => t.routineId === this.selectedRoutineId) ?? null;
	}

	get dialogRoutine(): RoutineTimerMeta | null {
		const active = this.selectedActiveTimer;
		if (active) {
			return {
				id: active.routineId,
				name: active.routineName,
				sessionGroup: active.sessionGroup,
				description: active.description,
				focusLevel: active.focusLevel,
				categoryName: active.categoryName,
				categoryColor: active.categoryColor,
				estimatedMinutes: active.estimatedMinutes,
				activityId: active.activityId,
				activityName: active.activityName,
				checklistItems: active.checklistItems
			};
		}
		return this.draftRoutine;
	}

	getTimer(routineId: string): ActiveRoutineTimerView | null {
		return this.activeTimers.find((t) => t.routineId === routineId) ?? null;
	}

	isTracking(routineId: string): boolean {
		return this.activeTimers.some((t) => t.routineId === routineId);
	}

	getSnapshot(timer: ActiveRoutineTimerView, nowMs?: number) {
		const ref = timer.segmentStartedAt ? (nowMs ?? liveClock.nowMs) : (nowMs ?? 0);
		return computeTimerSnapshot({
			mode: timer.mode,
			accumulatedSeconds: timer.accumulatedSeconds,
			segmentStartedAtMs: toEpochMs(timer.segmentStartedAt),
			targetSeconds: timer.targetSeconds,
			nowMs: ref
		});
	}

	getElapsedSeconds(timer: ActiveRoutineTimerView, nowMs?: number): number {
		return this.getSnapshot(timer, nowMs).elapsedSeconds;
	}

	getRemainingSeconds(timer: ActiveRoutineTimerView, nowMs?: number): number {
		return this.getSnapshot(timer, nowMs).remainingSeconds;
	}

	getStatus(timer: ActiveRoutineTimerView, nowMs?: number): RoutineTimerStatus {
		return this.getSnapshot(timer, nowMs).status;
	}

	openForRoutine(routine: RoutineView | RoutineTimerMeta) {
		const existing = this.getTimer(routine.id);
		this.selectedRoutineId = routine.id;
		if (existing) {
			this.draftRoutine = null;
		} else {
			this.draftRoutine = {
				id: routine.id,
				name: routine.name,
				sessionGroup: routine.sessionGroup,
				description: routine.description,
				focusLevel: routine.focusLevel,
				categoryName: routine.categoryName,
				categoryColor: routine.categoryColor,
				estimatedMinutes: routine.estimatedMinutes,
				activityId: routine.activityId,
				activityName: routine.activityName,
				checklistItems: routine.checklistItems.map((c) => ({
					id: c.id,
					label: c.label,
					sortOrder: c.sortOrder
				}))
			};
			this.draftMode = 'stopwatch';
			this.draftCheckedIds = [];
		}
		this.open = true;
	}

	openActiveById(routineId: string) {
		if (!this.getTimer(routineId)) return;
		this.selectedRoutineId = routineId;
		this.draftRoutine = null;
		this.open = true;
	}

	/**
	 * Starts a routine timer directly in `stopwatch` or `countdown` mode without popping open
	 * the configuration dialog first. If already active in the same mode, pauses when running
	 * or resumes when paused; if active in the opposite mode, switches mode and resumes.
	 */
	async startDirect(routine: RoutineView | RoutineTimerMeta, mode: RoutineTimerMode = 'stopwatch') {
		const existing = this.getTimer(routine.id);
		if (existing) {
			if (existing.mode !== mode) {
				const ok = await this.sendCommand(routine.id, { action: 'set_mode', mode });
				if (ok) {
					toast.success(
						mode === 'countdown'
							? m.routine_timer_switched_countdown({
									name: routine.name,
									minutes: String(routine.estimatedMinutes)
								})
							: m.routine_timer_switched_stopwatch({ name: routine.name })
					);
				}
				if (existing.segmentStartedAt === null) {
					await this.resume(routine.id);
				}
				return;
			}
			if (existing.segmentStartedAt === null) {
				await this.resume(routine.id);
			} else {
				await this.pause(routine.id);
			}
			return;
		}

		await timerFlow.requestStartRoutine({
			routineId: routine.id,
			routineName: routine.name,
			focusLevel: routine.focusLevel,
			onProceed: async () => {
				const ok = await this.sendCommand(routine.id, {
					action: 'start',
					mode,
					checkedItemIds: []
				});
				if (ok) {
					toast.success(
						mode === 'countdown'
							? m.routine_timer_countdown_started({
									minutes: String(routine.estimatedMinutes),
									name: routine.name
								})
							: m.routine_timer_tracking_toast({ name: routine.name })
					);
				}
			}
		});
	}

	async setMode(mode: RoutineTimerMode) {
		const active = this.selectedActiveTimer;
		if (!active) {
			this.draftMode = mode;
			return;
		}
		await this.sendCommand(active.routineId, { action: 'set_mode', mode });
	}

	async toggleStep(stepId: string, checked: boolean) {
		const active = this.selectedActiveTimer;
		if (!active) {
			this.draftCheckedIds = checked
				? [...new Set([...this.draftCheckedIds, stepId])]
				: this.draftCheckedIds.filter((id) => id !== stepId);
			return;
		}
		await this.toggleStepForRoutine(active.routineId, stepId, checked);
	}

	async toggleStepForRoutine(routineId: string, stepId: string, checked: boolean) {
		await this.sendCommand(routineId, { action: 'toggle_step', stepId, checked });
	}

	async startSelected() {
		const active = this.selectedActiveTimer;
		if (active) {
			await this.resume(active.routineId);
			return;
		}
		const draft = this.draftRoutine;
		if (!draft) return;
		await timerFlow.requestStartRoutine({
			routineId: draft.id,
			routineName: draft.name,
			focusLevel: draft.focusLevel,
			onProceed: async () => {
				const ok = await this.sendCommand(draft.id, {
					action: 'start',
					mode: this.draftMode,
					checkedItemIds: this.draftCheckedIds
				});
				if (ok) {
					this.draftRoutine = null;
					toast.success(m.routine_timer_tracking_toast({ name: draft.name }));
				}
			}
		});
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

	async discard(routineId: string) {
		const ok = await this.sendCommand(routineId, { action: 'discard' });
		if (ok && this.selectedRoutineId === routineId) {
			this.open = false;
			this.selectedRoutineId = null;
			this.draftRoutine = null;
		}
	}

	minimize() {
		this.open = false;
	}

	async complete(routineId: string, overrideDurationSeconds?: number): Promise<boolean> {
		if (this.busyRoutineId) return false;
		const active = this.getTimer(routineId);
		const name =
			active?.routineName ??
			(this.draftRoutine?.id === routineId
				? this.draftRoutine.name
				: m.active_sessions_routine_badge());
		const estMin =
			active?.estimatedMinutes ??
			(this.draftRoutine?.id === routineId ? this.draftRoutine.estimatedMinutes : 5);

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
			if (this.selectedRoutineId === routineId) {
				this.open = false;
				this.selectedRoutineId = null;
				this.draftRoutine = null;
			}
			toastWithUndo(
				m.routines_completed_toast({ name }),
				() => postJson(`/api/routines/${routineId}/undo`),
				{
					undoSuccessMessage: m.routines_undid_toast({ name })
				}
			);
			await invalidateAll();
			return true;
		} finally {
			this.busyRoutineId = null;
		}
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
		} finally {
			this.busyRoutineId = null;
		}
	}
}

export const routineTimer = new RoutineTimerStore();
