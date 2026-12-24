import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import type { ActiveSessionView } from '#lib/server/services/session.service.js';
import type { CompactTodoRef } from '#lib/server/services/todo.service.js';
import { computeTimerSnapshot, toEpochMs, type TimerStatus } from '#lib/domain/timer.js';
import { liveClock } from './clock.svelte.js';
import { timerFlow } from './timer-flow.svelte.js';

export type PomodoroStatus = 'idle' | TimerStatus;

export interface OpenPomodoroOptions {
	focusLevel?: FocusLevel;
	openTodos?: CompactTodoRef[];
	preselectedTodoId?: string | null;
	defaultMinutes?: number;
}

export interface DirectPomodoroTarget {
	activityId?: string | null;
	planItemId?: string | null;
	activityName: string;
	focusLevel: FocusLevel;
	openTodos?: CompactTodoRef[];
	preselectedTodoId?: string | null;
	defaultMinutes?: number;
}

class PomodoroStore {
	open = $state(false);
	activityId = $state<string | null>(null);
	planItemId = $state<string | null>(null);
	activityName = $state<string>('');
	focusLevel = $state<FocusLevel>('HIGH');
	openTodos = $state<CompactTodoRef[]>([]);
	preselectedTodoId = $state<string | null | undefined>(undefined);
	draftMinutes = $state(25);
	busy = $state(false);

	/** Active DB timers (running or paused) that currently carry a countdown. */
	get activeSessions(): ActiveSessionView[] {
		return timerFlow.activeSessions.filter(
			(s) => s.mode === 'countdown' && s.targetSeconds !== null && s.targetSeconds > 0
		);
	}

	private get selectedTargetId(): string | null {
		return this.planItemId ?? this.activityId;
	}

	private get selectedSession(): ActiveSessionView | null {
		if (this.planItemId) {
			return this.activeSessions.find((s) => s.planItemId === this.planItemId) ?? null;
		}
		if (!this.activityId) return null;
		return this.activeSessions.find((s) => s.activityId === this.activityId) ?? null;
	}

	getSnapshotForSession(session: ActiveSessionView, nowMs?: number) {
		const isRunning = session.segmentStartedAt !== null;
		return computeTimerSnapshot({
			mode: 'countdown',
			accumulatedSeconds: session.accumulatedSeconds,
			segmentStartedAtMs: toEpochMs(session.segmentStartedAt),
			targetSeconds:
				session.targetSeconds ?? Math.max(1, session.pomodoroDurationMinutes ?? 25) * 60,
			nowMs: isRunning ? (nowMs ?? liveClock.nowMs) : 0
		});
	}

	get status(): PomodoroStatus {
		const sess = this.selectedSession;
		if (!sess) return 'idle';
		return this.getSnapshotForSession(sess).status;
	}

	get durationMinutes(): number {
		return this.selectedSession?.pomodoroDurationMinutes ?? this.draftMinutes;
	}

	get totalSeconds(): number {
		return this.selectedSession?.targetSeconds ?? Math.max(1, this.durationMinutes) * 60;
	}

	get remainingSeconds(): number {
		const sess = this.selectedSession;
		if (!sess) return this.draftMinutes * 60;
		return this.getSnapshotForSession(sess).remainingSeconds;
	}

	get progressPercent(): number {
		const sess = this.selectedSession;
		if (!sess) return 0;
		return this.getSnapshotForSession(sess).progressPercent;
	}

	isTrackingActivity(activityId: string): boolean {
		return this.activeSessions.some((s) => s.activityId === activityId);
	}

	getRemainingForSession(session: ActiveSessionView, nowMs = liveClock.nowMs): number {
		if (session.mode !== 'countdown' || !session.targetSeconds) return 0;
		return this.getSnapshotForSession(session, nowMs).remainingSeconds;
	}

	getRemainingForActivity(activityId: string, nowMs = liveClock.nowMs): number {
		const sess = this.activeSessions.find((s) => s.activityId === activityId);
		return sess ? this.getRemainingForSession(sess, nowMs) : 0;
	}

	async togglePause() {
		const sess = this.selectedSession;
		if (!sess) return;
		await timerFlow.togglePauseSession(sess);
	}

	openForSession(session: ActiveSessionView) {
		if (session.planItemId) {
			this.openForPlanItem(session.planItemId, session.activityName, {
				activityId: session.activityId,
				focusLevel: session.focusLevel,
				defaultMinutes: session.pomodoroDurationMinutes ?? 25
			});
			return;
		}
		if (session.activityId) {
			this.openForActivity(session.activityId, session.activityName, {
				focusLevel: session.focusLevel,
				defaultMinutes: session.pomodoroDurationMinutes ?? 25
			});
		}
	}

	openForActivity(activityId: string, activityName: string, opts?: OpenPomodoroOptions) {
		this.activityId = activityId;
		this.planItemId = null;
		this.activityName = activityName;
		this.focusLevel = opts?.focusLevel ?? 'HIGH';
		this.openTodos = opts?.openTodos ?? [];
		this.preselectedTodoId = opts?.preselectedTodoId;
		if (!this.isTrackingActivity(activityId)) {
			this.draftMinutes = opts?.defaultMinutes ?? 25;
		}
		this.open = true;
	}

	openForPlanItem(
		planItemId: string,
		title: string,
		opts?: { activityId?: string | null; focusLevel?: FocusLevel; defaultMinutes?: number }
	) {
		this.planItemId = planItemId;
		this.activityId = opts?.activityId ?? null;
		this.activityName = title;
		this.focusLevel = opts?.focusLevel ?? 'HIGH';
		this.openTodos = [];
		this.preselectedTodoId = undefined;
		if (!this.activeSessions.some((s) => s.planItemId === planItemId)) {
			this.draftMinutes = opts?.defaultMinutes ?? 25;
		}
		this.open = true;
	}

	/**
	 * Opens the Pomodoro countdown dialog for an Activity, Todo, or Plan Item (using a 25m
	 * Pomodoro default if idle, or displaying the live countdown if already running).
	 */
	async startDirect(target: DirectPomodoroTarget) {
		const defaultMinutes = target.defaultMinutes ?? 25;
		if (target.planItemId) {
			this.openForPlanItem(target.planItemId, target.activityName, {
				activityId: target.activityId,
				focusLevel: target.focusLevel,
				defaultMinutes
			});
			return;
		}

		if (target.activityId) {
			this.openForActivity(target.activityId, target.activityName, {
				focusLevel: target.focusLevel,
				openTodos: target.openTodos,
				preselectedTodoId: target.preselectedTodoId,
				defaultMinutes
			});
		}
	}

	setDuration(minutes: number) {
		if (this.status !== 'idle') return;
		this.draftMinutes = Math.max(1, Math.min(180, Math.round(minutes)));
	}

	async start() {
		const targetId = this.selectedTargetId;
		if (!targetId || this.busy) return;
		const actId = this.activityId;
		const planId = this.planItemId;
		const actName = this.activityName;
		const mins = this.draftMinutes;

		const alreadyRunning = timerFlow.activeSessions.some((s) =>
			planId ? s.planItemId === planId : Boolean(actId && s.activityId === actId)
		);
		if (alreadyRunning) {
			const ok = await this.updateRemote(targetId, { durationMinutes: mins });
			if (ok) this.open = false;
			return;
		}

		this.open = false;
		if (planId) {
			await timerFlow.requestStartPlanItem({
				planItemId: planId,
				activityId: actId,
				title: actName,
				focusLevel: this.focusLevel,
				pomodoroMinutes: mins
			});
		} else if (actId) {
			await timerFlow.requestStart({
				activityId: actId,
				activityName: actName,
				focusLevel: this.focusLevel,
				openTodos: this.openTodos,
				preselectedTodoId: this.preselectedTodoId,
				pomodoroMinutes: mins
			});
		}
	}

	async extendMinutes(extraMinutes = 5) {
		const targetId = this.selectedTargetId;
		if (!targetId || this.busy) return;
		await this.updateRemote(targetId, { extendMinutes: extraMinutes });
	}

	stopAndWrapUp() {
		const actName = this.activityName;
		if (this.planItemId) {
			const pId = this.planItemId;
			this.open = false;
			timerFlow.requestStopByPlanItemId(pId, actName);
			return;
		}
		if (!this.activityId) return;
		const actId = this.activityId;
		this.open = false;
		timerFlow.requestStopByActivityId(actId, actName);
	}

	async clearCountdown() {
		const targetId = this.selectedTargetId;
		if (this.selectedSession && targetId) {
			const ok = await this.updateRemote(targetId, { clear: true });
			if (!ok) return;
		}
		this.open = false;
	}

	private async updateRemote(
		targetId: string,
		body: { durationMinutes?: number; extendMinutes?: number; clear?: boolean }
	): Promise<boolean> {
		this.busy = true;
		try {
			const res = await fetch(`/api/sessions/${targetId}/pomodoro`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				toast.error(m.pomodoro_update_error());
				return false;
			}
			await invalidateAll();
			return true;
		} finally {
			this.busy = false;
		}
	}
}

export const pomodoro = new PomodoroStore();
