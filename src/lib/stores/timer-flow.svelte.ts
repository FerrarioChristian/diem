import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import { computeTimerSnapshot, toEpochMs } from '#lib/domain/timer.js';
import { liveClock } from './clock.svelte.js';
import { checkFocusCompatibility, type FocusLevel } from '#lib/ui/focus.js';
import type { ActiveSessionView } from '#lib/server/services/session.service.js';
import type { ActiveRoutineTimerView } from '#lib/server/services/routine-timer.service.js';
import type { CompactTodoRef } from '#lib/server/services/todo.service.js';

export interface StartTimerToastFeedback {
	description?: string;
	action?: {
		label: string;
		onClick: () => void;
	};
}

export interface StartTimerRequest {
	activityId: string;
	activityName: string;
	focusLevel: FocusLevel;
	openTodos?: CompactTodoRef[];
	preselectedTodoId?: string | null;
	pomodoroMinutes?: number | null;
	toastFeedback?: StartTimerToastFeedback;
}

export interface FocusConflictItem {
	id: string;
	kind: 'ACTIVITY' | 'ROUTINE';
	activityId: string;
	routineId?: string;
	activityName: string;
	focusLevel: FocusLevel;
}

type PendingStartPayload =
	| {
			kind: 'ACTIVITY';
			activityId: string | null;
			planItemId?: string | null;
			activityName: string;
			focusLevel: FocusLevel;
			todoId?: string | null;
			newTodoTitle?: string | null;
			pomodoroMinutes?: number | null;
			toastFeedback?: StartTimerToastFeedback;
	  }
	| {
			kind: 'ROUTINE';
			routineId: string;
			activityName: string;
			focusLevel: FocusLevel;
			onProceed: () => Promise<void>;
	  };

class TimerFlowStore {
	busy = $state(false);

	// Start with Todo picker
	startDialogOpen = $state(false);
	startRequest = $state<StartTimerRequest | null>(null);

	// Soft Focus Conflict dialog
	conflictDialogOpen = $state(false);
	pendingStart = $state<PendingStartPayload | null>(null);
	conflictingSessions = $state<FocusConflictItem[]>([]);
	conflictReason = $state<string | null>(null);

	// Stop Session Wrap-Up dialog
	wrapUpDialogOpen = $state(false);
	stoppingSession = $state<ActiveSessionView | null>(null);
	adjustDurationMode = $state(false);

	// Forgotten-timer banners dismissed for the current browser session
	private dismissedForgottenIds = new SvelteSet<string>();

	dismissForgotten(id: string) {
		this.dismissedForgottenIds.add(id);
	}

	isForgottenDismissed(id: string): boolean {
		return this.dismissedForgottenIds.has(id);
	}

	/** Live DB-backed active sessions directly from SvelteKit's reactive layout data. */
	get activeSessions(): ActiveSessionView[] {
		return (page.data.activeSessions as ActiveSessionView[] | undefined) ?? [];
	}

	/** Live DB-backed running routine timers (paused timers do not conflict). */
	private get runningRoutineTimers(): ActiveRoutineTimerView[] {
		const all = (page.data.activeRoutineTimers as ActiveRoutineTimerView[] | undefined) ?? [];
		return all.filter((rt) => rt.segmentStartedAt !== null);
	}

	private get activeFocusItems(): FocusConflictItem[] {
		const activityItems: FocusConflictItem[] = this.activeSessions.map((s) => ({
			id: s.id,
			kind: 'ACTIVITY',
			activityId: s.activityId ?? s.planItemId ?? s.id,
			activityName: s.activityName,
			focusLevel: s.focusLevel
		}));
		const routineItems: FocusConflictItem[] = this.runningRoutineTimers.map((rt) => ({
			id: `routine:${rt.routineId}`,
			kind: 'ROUTINE',
			activityId: `routine:${rt.routineId}`,
			routineId: rt.routineId,
			activityName: rt.routineName,
			focusLevel: rt.focusLevel
		}));
		return [...activityItems, ...routineItems];
	}

	async requestStart(req: StartTimerRequest) {
		if (this.busy) return;
		const openTodos = req.openTodos ?? [];
		if (openTodos.length > 0 && req.preselectedTodoId === undefined) {
			this.startRequest = req;
			this.startDialogOpen = true;
			return;
		}
		await this.proceedStart({
			kind: 'ACTIVITY',
			activityId: req.activityId,
			activityName: req.activityName,
			focusLevel: req.focusLevel,
			todoId: req.preselectedTodoId ?? null,
			pomodoroMinutes: req.pomodoroMinutes ?? null,
			toastFeedback: req.toastFeedback
		});
	}

	async requestStartPlanItem(req: {
		planItemId: string;
		activityId?: string | null;
		title: string;
		focusLevel: FocusLevel;
		pomodoroMinutes?: number | null;
		toastFeedback?: StartTimerToastFeedback;
	}) {
		if (this.busy) return;
		await this.proceedStart({
			kind: 'ACTIVITY',
			activityId: req.activityId ?? null,
			planItemId: req.planItemId,
			activityName: req.title,
			focusLevel: req.focusLevel,
			pomodoroMinutes: req.pomodoroMinutes ?? null,
			toastFeedback: req.toastFeedback
		});
	}

	/**
	 * Checks focus-matrix compatibility before starting or resuming a routine timer.
	 * If compatible, executes `onProceed` immediately; otherwise opens FocusConflictDialog.
	 */
	async requestStartRoutine(req: {
		routineId: string;
		routineName: string;
		focusLevel: FocusLevel;
		onProceed: () => Promise<void>;
	}) {
		if (this.busy) return;
		const compat = checkFocusCompatibility(
			this.activeFocusItems,
			req.focusLevel,
			`routine:${req.routineId}`
		);
		if (!compat.compatible) {
			this.pendingStart = {
				kind: 'ROUTINE',
				routineId: req.routineId,
				activityName: req.routineName,
				focusLevel: req.focusLevel,
				onProceed: req.onProceed
			};
			this.conflictingSessions = compat.conflicting;
			this.conflictReason = compat.reason;
			this.conflictDialogOpen = true;
			return;
		}
		await req.onProceed();
	}

	async confirmStartSelection(selection: { todoId?: string | null; newTodoTitle?: string | null }) {
		if (!this.startRequest) return;
		const req = this.startRequest;
		this.startDialogOpen = false;
		this.startRequest = null;
		await this.proceedStart({
			kind: 'ACTIVITY',
			activityId: req.activityId,
			activityName: req.activityName,
			focusLevel: req.focusLevel,
			todoId: selection.todoId ?? null,
			newTodoTitle: selection.newTodoTitle ?? null,
			pomodoroMinutes: req.pomodoroMinutes ?? null,
			toastFeedback: req.toastFeedback
		});
	}

	private async proceedStart(payload: Extract<PendingStartPayload, { kind: 'ACTIVITY' }>) {
		const compat = checkFocusCompatibility(
			this.activeFocusItems,
			payload.focusLevel,
			payload.activityId ?? payload.planItemId ?? undefined
		);
		if (!compat.compatible) {
			this.pendingStart = payload;
			this.conflictingSessions = compat.conflicting;
			this.conflictReason = compat.reason;
			this.conflictDialogOpen = true;
			return;
		}

		await this.executeStart(payload, []);
	}

	async resolveConflict(mode: 'stop_conflicting' | 'run_both') {
		if (!this.pendingStart) return;
		const payload = this.pendingStart;
		const conflicting = this.conflictingSessions;
		this.conflictDialogOpen = false;
		this.pendingStart = null;
		this.conflictingSessions = [];
		this.conflictReason = null;

		const stopActivityIds =
			mode === 'stop_conflicting'
				? conflicting.filter((c) => c.kind === 'ACTIVITY').map((c) => c.activityId)
				: [];
		const pauseRoutineIds =
			mode === 'stop_conflicting'
				? conflicting.filter((c) => c.kind === 'ROUTINE' && c.routineId).map((c) => c.routineId!)
				: [];

		if (pauseRoutineIds.length > 0) {
			await Promise.all(
				pauseRoutineIds.map((rid) =>
					fetch(`/api/routine-timers/${rid}`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ action: 'pause' })
					})
				)
			);
		}

		if (payload.kind === 'ACTIVITY') {
			await this.executeStart(payload, stopActivityIds);
			return;
		}

		if (stopActivityIds.length > 0) {
			await Promise.all(
				stopActivityIds.map((aid) =>
					fetch(`/api/sessions/${aid}/stop`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: '{}'
					})
				)
			);
		}
		await payload.onProceed();
	}

	cancelConflict() {
		this.conflictDialogOpen = false;
		this.pendingStart = null;
		this.conflictingSessions = [];
		this.conflictReason = null;
	}

	private async executeStart(
		payload: Extract<PendingStartPayload, { kind: 'ACTIVITY' }>,
		stopActivityIds: string[]
	) {
		if (this.busy) return;
		this.busy = true;
		try {
			const res = await fetch('/api/sessions/start', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					activityId: payload.planItemId ? null : payload.activityId,
					planItemId: payload.planItemId ?? null,
					todoId: payload.todoId ?? null,
					newTodoTitle: payload.newTodoTitle ?? null,
					stopActivityIds,
					pomodoroMinutes: payload.pomodoroMinutes ?? null
				})
			});
			if (res.ok) {
				toast.success(
					m.timer_tracking_toast({ name: payload.activityName }),
					payload.toastFeedback
				);
				await invalidateAll();
			} else {
				const err = await res.json().catch(() => ({}));
				toast.error(String(err.error ?? m.timer_start_error()));
			}
		} finally {
			this.busy = false;
		}
	}

	requestStop(session: ActiveSessionView, opts?: { adjustDuration?: boolean }) {
		this.stoppingSession = session;
		this.adjustDurationMode = Boolean(opts?.adjustDuration);
		this.wrapUpDialogOpen = true;
	}

	async discardSession(session: ActiveSessionView): Promise<boolean> {
		const targetId = session.activityId ?? session.planItemId ?? session.id;
		if (!targetId || this.busy) return false;
		this.busy = true;
		try {
			const res = await fetch(`/api/sessions/${targetId}/stop`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ discard: true })
			});
			if (res.ok) {
				toast(m.timer_discarded_toast({ name: session.activityName }));
				if (this.stoppingSession?.id === session.id) {
					this.wrapUpDialogOpen = false;
					this.stoppingSession = null;
					this.adjustDurationMode = false;
				}
				await invalidateAll();
				return true;
			}
			toast.error(m.timer_stop_error());
			return false;
		} finally {
			this.busy = false;
		}
	}

	getSessionSnapshot(session: ActiveSessionView, nowMs?: number) {
		const isRunning = session.segmentStartedAt !== null;
		return computeTimerSnapshot({
			mode: session.mode,
			accumulatedSeconds: session.accumulatedSeconds,
			segmentStartedAtMs: toEpochMs(session.segmentStartedAt),
			targetSeconds: session.targetSeconds ?? 0,
			nowMs: isRunning ? (nowMs ?? liveClock.nowMs) : 0
		});
	}

	async togglePauseSession(session: ActiveSessionView): Promise<boolean> {
		const targetId = session.planItemId ?? session.activityId ?? session.id;
		if (!targetId || this.busy) return false;
		const action = session.segmentStartedAt !== null ? 'pause' : 'resume';
		this.busy = true;
		try {
			const res = await fetch(`/api/sessions/${targetId}/pause`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action })
			});
			if (!res.ok) {
				toast.error(m.timer_stop_error());
				return false;
			}
			await invalidateAll();
			return true;
		} catch {
			toast.error(m.timer_stop_error());
			return false;
		} finally {
			this.busy = false;
		}
	}

	requestStopByActivityId(activityId: string, fallbackName: string) {
		const found = this.activeSessions.find((s) => s.activityId === activityId);
		if (found) {
			this.requestStop(found);
			return;
		}
		const nowIso = new Date().toISOString();
		this.requestStop({
			id: activityId,
			activeSessionId: null,
			activityId,
			planItemId: null,
			activityName: fallbackName,
			categoryName: null,
			categoryColor: 'slate',
			focusLevel: 'HIGH',
			todoId: null,
			todoTitle: null,
			openTodos: [],
			mode: 'stopwatch',
			targetSeconds: null,
			accumulatedSeconds: 0,
			segmentStartedAt: nowIso,
			startAt: nowIso,
			pomodoroDurationMinutes: null,
			pomodoroEndAt: null
		});
	}

	requestStopByPlanItemId(planItemId: string, fallbackName: string) {
		const found = this.activeSessions.find((s) => s.planItemId === planItemId);
		if (found) {
			this.requestStop(found);
			return;
		}
		const nowIso = new Date().toISOString();
		this.requestStop({
			id: planItemId,
			activeSessionId: null,
			activityId: null,
			planItemId,
			activityName: fallbackName,
			categoryName: null,
			categoryColor: 'slate',
			focusLevel: 'MEDIUM',
			todoId: null,
			todoTitle: null,
			openTodos: [],
			mode: 'stopwatch',
			targetSeconds: null,
			accumulatedSeconds: 0,
			segmentStartedAt: nowIso,
			startAt: nowIso,
			pomodoroDurationMinutes: null,
			pomodoroEndAt: null
		});
	}

	async confirmStop(opts?: {
		notes?: string | null;
		markTodoDone?: boolean;
		completedTodoIds?: string[];
		markPlanItemDone?: boolean;
		nextTodoTitle?: string | null;
		nextTodoPlannedDate?: string | null;
		nextTodoEstimatedMinutes?: number | null;
		discard?: boolean;
		overrideEndAt?: string | null;
	}) {
		if (!this.stoppingSession || this.busy) return;
		const session = this.stoppingSession;
		const targetId = session.activityId ?? session.planItemId;
		if (!targetId) return;
		this.busy = true;
		try {
			const res = await fetch(`/api/sessions/${targetId}/stop`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(opts ?? {})
			});
			if (res.ok) {
				toast.success(
					opts?.discard
						? m.timer_discarded_toast({ name: session.activityName })
						: m.timer_stopped_toast({ name: session.activityName })
				);
				this.wrapUpDialogOpen = false;
				this.stoppingSession = null;
				this.adjustDurationMode = false;
				await invalidateAll();
			} else {
				toast.error(m.timer_stop_error());
			}
		} finally {
			this.busy = false;
		}
	}
}

export const timerFlow = new TimerFlowStore();
