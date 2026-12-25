import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import {
	computeCountdownSnapshot,
	computeTimerSnapshot,
	toEpochMs,
	type TimerMode,
	type TimerStatus
} from '#lib/domain/timer.js';
import type { ActiveSessionView } from '#lib/server/services/session.service.js';
import type { ActiveRoutineTimerView } from '#lib/server/services/routine-timer.service.js';
import type { CompactTodoRef } from '#lib/server/services/todo.service.js';
import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
import { liveClock } from './clock.svelte.js';
import { routineTimer, type RoutineTimerTarget } from './routine-timer.svelte.js';
import { timerFlow } from './timer-flow.svelte.js';

export type TimerDialogStatus = 'idle' | TimerStatus;
export type PomodoroBreakKind = 'short' | 'long';

export type TimerDialogTarget =
	| {
			kind: 'ACTIVITY';
			activityId: string;
			title: string;
			focusLevel: FocusLevel;
			openTodos: CompactTodoRef[];
			preselectedTodoId?: string | null;
			defaultMinutes?: number;
	  }
	| {
			kind: 'PLAN_ITEM';
			planItemId: string;
			activityId?: string | null;
			title: string;
			focusLevel: FocusLevel;
			defaultMinutes?: number;
	  }
	| {
			kind: 'ROUTINE';
			routine: RoutineTimerTarget;
	  };

export interface PomodoroBreakState {
	kind: PomodoroBreakKind;
	endAtMs: number;
	totalSeconds: number;
	resumeTarget: TimerDialogTarget | null;
}

const PREFS_STORAGE_KEY = 'diem:timer-dialog-prefs:v1';
const CYCLES_STORAGE_KEY = 'diem:pomo-cycles:v1';

interface StoredDialogPrefs {
	lastMode?: TimerMode;
	pomodoroBreaksActivity?: boolean;
	pomodoroBreaksRoutine?: boolean;
}

function getTodayKey(): string {
	const d = new Date();
	const y = d.getFullYear();
	const mo = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${mo}-${day}`;
}

function loadPrefs(): StoredDialogPrefs {
	if (typeof window === 'undefined') return {};
	try {
		const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as unknown;
		return parsed && typeof parsed === 'object' ? (parsed as StoredDialogPrefs) : {};
	} catch {
		return {};
	}
}

function savePrefs(prefs: StoredDialogPrefs) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
	} catch {
		// Ignore storage errors
	}
}

function loadTodayCycleCount(): number {
	if (typeof window === 'undefined') return 0;
	try {
		const raw = window.localStorage.getItem(CYCLES_STORAGE_KEY);
		if (!raw) return 0;
		const parsed = JSON.parse(raw) as { date?: string; count?: number };
		if (parsed.date === getTodayKey() && typeof parsed.count === 'number' && parsed.count >= 0) {
			return Math.floor(parsed.count);
		}
	} catch {
		// Ignore storage errors
	}
	return 0;
}

function persistTodayCycleCount(count: number) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(CYCLES_STORAGE_KEY, JSON.stringify({ date: getTodayKey(), count }));
	} catch {
		// Ignore storage errors
	}
}

function toRoutineTarget(rt: ActiveRoutineTimerView): RoutineTimerTarget {
	return {
		id: rt.routineId,
		name: rt.routineName,
		sessionGroup: rt.sessionGroup,
		description: rt.description,
		focusLevel: rt.focusLevel,
		estimatedMinutes: rt.estimatedMinutes,
		activityId: rt.activityId,
		activityName: rt.activityName,
		checklistItems: rt.checklistItems
	};
}

class TimerDialogStore {
	open = $state(false);
	target = $state<TimerDialogTarget | null>(null);
	draftMode = $state<TimerMode>('stopwatch');
	draftMinutes = $state(25);
	pomodoroBreaksActivity = $state(true);
	pomodoroBreaksRoutine = $state(false);
	selectedTodoId = $state<string>('__general__');
	newTodoTitle = $state('');
	draftCheckedIds = $state<string[]>([]);
	busy = $state(false);

	completedCyclesToday = $state(loadTodayCycleCount());
	breakState = $state<PomodoroBreakState | null>(null);

	constructor() {
		const prefs = loadPrefs();
		if (prefs.lastMode === 'stopwatch' || prefs.lastMode === 'countdown') {
			this.draftMode = prefs.lastMode;
		}
		if (typeof prefs.pomodoroBreaksActivity === 'boolean') {
			this.pomodoroBreaksActivity = prefs.pomodoroBreaksActivity;
		}
		if (typeof prefs.pomodoroBreaksRoutine === 'boolean') {
			this.pomodoroBreaksRoutine = prefs.pomodoroBreaksRoutine;
		}
	}

	private persistPrefs() {
		savePrefs({
			lastMode: this.draftMode,
			pomodoroBreaksActivity: this.pomodoroBreaksActivity,
			pomodoroBreaksRoutine: this.pomodoroBreaksRoutine
		});
	}

	/** Active DB-backed Activity/PlanItem sessions currently running a countdown. */
	get activeCountdownSessions(): ActiveSessionView[] {
		return timerFlow.activeSessions.filter(
			(s) => s.mode === 'countdown' && s.targetSeconds !== null && s.targetSeconds > 0
		);
	}

	get activeSession(): ActiveSessionView | null {
		const t = this.target;
		if (!t || t.kind === 'ROUTINE') return null;
		if (t.kind === 'PLAN_ITEM') {
			return timerFlow.activeSessions.find((s) => s.planItemId === t.planItemId) ?? null;
		}
		return timerFlow.activeSessions.find((s) => s.activityId === t.activityId) ?? null;
	}

	get activeRoutine(): ActiveRoutineTimerView | null {
		const t = this.target;
		if (!t || t.kind !== 'ROUTINE') return null;
		return routineTimer.getTimer(t.routine.id);
	}

	get isActive(): boolean {
		return this.activeSession !== null || this.activeRoutine !== null;
	}

	get isBreakActive(): boolean {
		return this.breakState !== null;
	}

	get pomodoroBreaksEnabled(): boolean {
		if (!this.target) return this.pomodoroBreaksActivity;
		return this.target.kind === 'ROUTINE'
			? this.pomodoroBreaksRoutine
			: this.pomodoroBreaksActivity;
	}

	setPomodoroBreaksEnabled(enabled: boolean) {
		if (this.target?.kind === 'ROUTINE') {
			this.pomodoroBreaksRoutine = enabled;
		} else {
			this.pomodoroBreaksActivity = enabled;
		}
		this.persistPrefs();
	}

	get mode(): TimerMode {
		if (this.activeSession) return this.activeSession.mode;
		if (this.activeRoutine) return this.activeRoutine.mode;
		return this.draftMode;
	}

	get durationMinutes(): number {
		if (this.activeSession?.targetSeconds) {
			return Math.max(1, Math.round(this.activeSession.targetSeconds / 60));
		}
		if (this.activeRoutine?.targetSeconds) {
			return Math.max(1, Math.round(this.activeRoutine.targetSeconds / 60));
		}
		return this.draftMinutes;
	}

	getSnapshotForSession(session: ActiveSessionView, nowMs?: number) {
		const isRunning = session.segmentStartedAt !== null;
		return computeTimerSnapshot({
			mode: session.mode,
			accumulatedSeconds: session.accumulatedSeconds,
			segmentStartedAtMs: toEpochMs(session.segmentStartedAt),
			targetSeconds: session.targetSeconds ?? 0,
			nowMs: isRunning ? (nowMs ?? liveClock.nowMs) : 0
		});
	}

	get activeSnapshot() {
		if (this.activeSession) {
			return this.getSnapshotForSession(this.activeSession);
		}
		if (this.activeRoutine) {
			return routineTimer.getSnapshot(this.activeRoutine);
		}
		return null;
	}

	get status(): TimerDialogStatus {
		return this.activeSnapshot?.status ?? 'idle';
	}

	get elapsedSeconds(): number {
		return this.activeSnapshot?.elapsedSeconds ?? 0;
	}

	get remainingSeconds(): number {
		if (!this.activeSnapshot) return Math.max(1, this.draftMinutes) * 60;
		return this.activeSnapshot.remainingSeconds;
	}

	get progressPercent(): number {
		if (!this.activeSnapshot) return 0;
		if (this.mode === 'countdown') return this.activeSnapshot.progressPercent;
		return Math.round(((this.activeSnapshot.elapsedSeconds % 60) / 60) * 100);
	}

	get breakSnapshot() {
		if (!this.breakState) return null;
		return computeCountdownSnapshot({
			endAtMs: this.breakState.endAtMs,
			totalSeconds: this.breakState.totalSeconds,
			nowMs: liveClock.nowMs
		});
	}

	get breakRemainingSeconds(): number {
		return this.breakSnapshot?.remainingSeconds ?? 0;
	}

	get breakProgressPercent(): number {
		return this.breakSnapshot?.progressPercent ?? 0;
	}

	get breakStatus(): 'idle' | 'running' | 'completed' {
		return this.breakSnapshot?.status ?? 'idle';
	}

	get cyclesBeforeLongBreak(): number {
		return timerAlerts.cyclesBeforeLongBreak;
	}

	get nextBreakKind(): PomodoroBreakKind {
		const threshold = this.cyclesBeforeLongBreak;
		return this.completedCyclesToday > 0 && this.completedCyclesToday % threshold === 0
			? 'long'
			: 'short';
	}

	get nextBreakMinutes(): number {
		return this.nextBreakKind === 'long'
			? timerAlerts.longBreakMinutes
			: timerAlerts.shortBreakMinutes;
	}

	recordCompletedCycle() {
		const refreshed = loadTodayCycleCount();
		const next = Math.max(this.completedCyclesToday, refreshed) + 1;
		this.completedCyclesToday = next;
		persistTodayCycleCount(next);
	}

	openForActivity(opts: {
		activityId: string;
		title: string;
		focusLevel: FocusLevel;
		openTodos?: CompactTodoRef[];
		preselectedTodoId?: string | null;
		defaultMinutes?: number;
		initialMode?: TimerMode;
	}) {
		this.breakState = null;
		const existing = timerFlow.activeSessions.find((s) => s.activityId === opts.activityId);
		const openTodos = opts.openTodos ?? existing?.openTodos ?? [];
		this.target = {
			kind: 'ACTIVITY',
			activityId: opts.activityId,
			title: opts.title,
			focusLevel: opts.focusLevel,
			openTodos,
			preselectedTodoId: opts.preselectedTodoId,
			defaultMinutes: opts.defaultMinutes
		};
		if (existing) {
			this.draftMode = existing.mode;
			this.draftMinutes = existing.pomodoroDurationMinutes ?? opts.defaultMinutes ?? 25;
		} else {
			if (opts.initialMode) this.draftMode = opts.initialMode;
			this.draftMinutes = opts.defaultMinutes ?? 25;
			this.selectedTodoId =
				opts.preselectedTodoId !== undefined
					? (opts.preselectedTodoId ?? '__general__')
					: (openTodos[0]?.id ?? '__general__');
			this.newTodoTitle = '';
		}
		this.open = true;
	}

	openForPlanItem(opts: {
		planItemId: string;
		activityId?: string | null;
		title: string;
		focusLevel: FocusLevel;
		defaultMinutes?: number;
		initialMode?: TimerMode;
	}) {
		this.breakState = null;
		const existing = timerFlow.activeSessions.find((s) => s.planItemId === opts.planItemId);
		this.target = {
			kind: 'PLAN_ITEM',
			planItemId: opts.planItemId,
			activityId: opts.activityId ?? null,
			title: opts.title,
			focusLevel: opts.focusLevel,
			defaultMinutes: opts.defaultMinutes
		};
		if (existing) {
			this.draftMode = existing.mode;
			this.draftMinutes = existing.pomodoroDurationMinutes ?? opts.defaultMinutes ?? 25;
		} else {
			if (opts.initialMode) this.draftMode = opts.initialMode;
			this.draftMinutes = opts.defaultMinutes ?? 25;
		}
		this.open = true;
	}

	openForRoutine(routine: RoutineTimerTarget, opts?: { initialMode?: TimerMode }) {
		this.breakState = null;
		const existing = routineTimer.getTimer(routine.id);
		this.target = { kind: 'ROUTINE', routine };
		if (existing) {
			this.draftMode = existing.mode;
			this.draftMinutes = Math.max(1, Math.round(existing.targetSeconds / 60));
		} else {
			if (opts?.initialMode) this.draftMode = opts.initialMode;
			this.draftMinutes = Math.max(1, routine.estimatedMinutes || 10);
			this.draftCheckedIds = [];
		}
		this.open = true;
	}

	openForActiveSession(session: ActiveSessionView) {
		this.breakState = null;
		if (session.planItemId) {
			this.openForPlanItem({
				planItemId: session.planItemId,
				activityId: session.activityId,
				title: session.activityName,
				focusLevel: session.focusLevel,
				defaultMinutes: session.pomodoroDurationMinutes ?? 25
			});
			return;
		}
		if (session.activityId) {
			this.openForActivity({
				activityId: session.activityId,
				title: session.activityName,
				focusLevel: session.focusLevel,
				openTodos: session.openTodos,
				preselectedTodoId: session.todoId,
				defaultMinutes: session.pomodoroDurationMinutes ?? 25
			});
		}
	}

	openForActiveRoutine(routineId: string) {
		const active = routineTimer.getTimer(routineId);
		if (!active) return;
		this.openForRoutine(toRoutineTarget(active));
	}

	openBreak() {
		if (!this.breakState) return;
		this.open = true;
	}

	setDuration(minutes: number) {
		if (this.isActive) return;
		const safe = Math.max(1, Math.min(240, Math.round(minutes)));
		if (Number.isFinite(safe)) {
			this.draftMinutes = safe;
		}
	}

	async setMode(nextMode: TimerMode) {
		if (!this.isActive) {
			this.draftMode = nextMode;
			this.persistPrefs();
			return;
		}
		if (this.mode === nextMode) return;

		if (this.activeRoutine) {
			await routineTimer.setModeForRoutine(
				this.activeRoutine.routineId,
				nextMode,
				nextMode === 'countdown' ? this.draftMinutes : undefined
			);
			return;
		}

		if (this.activeSession) {
			const targetId = this.activeSession.planItemId ?? this.activeSession.activityId;
			if (!targetId) return;
			await this.updateSessionPomodoroRemote(
				targetId,
				nextMode === 'countdown' ? { durationMinutes: this.draftMinutes } : { clear: true }
			);
		}
	}

	toggleRoutineStep(stepId: string, checked: boolean) {
		if (this.activeRoutine) {
			routineTimer.toggleStepForRoutine(this.activeRoutine.routineId, stepId, checked);
			return;
		}
		if (checked) {
			if (!this.draftCheckedIds.includes(stepId)) {
				this.draftCheckedIds = [...this.draftCheckedIds, stepId];
			}
		} else {
			this.draftCheckedIds = this.draftCheckedIds.filter((id) => id !== stepId);
		}
	}

	async start() {
		const t = this.target;
		if (!t || this.busy || this.isActive) return;
		this.breakState = null;
		this.persistPrefs();

		const mode = this.draftMode;
		const mins = this.draftMinutes;

		if (t.kind === 'ROUTINE') {
			await routineTimer.start(t.routine, {
				mode,
				targetMinutes: mode === 'countdown' ? mins : undefined,
				checkedItemIds: this.draftCheckedIds
			});
			return;
		}

		if (t.kind === 'PLAN_ITEM') {
			this.open = false;
			await timerFlow.requestStartPlanItem({
				planItemId: t.planItemId,
				activityId: t.activityId,
				title: t.title,
				focusLevel: t.focusLevel,
				pomodoroMinutes: mode === 'countdown' ? mins : null
			});
			return;
		}

		const trimmedNewTodo = this.newTodoTitle.trim();
		const resolvedTodoId = trimmedNewTodo
			? null
			: this.selectedTodoId === '__general__'
				? null
				: this.selectedTodoId;

		this.open = false;
		await timerFlow.requestStart({
			activityId: t.activityId,
			activityName: t.title,
			focusLevel: t.focusLevel,
			preselectedTodoId: resolvedTodoId,
			newTodoTitle: trimmedNewTodo || null,
			pomodoroMinutes: mode === 'countdown' ? mins : null
		});
	}

	async togglePause() {
		if (this.activeSession) {
			await timerFlow.togglePauseSession(this.activeSession);
			return;
		}
		if (this.activeRoutine) {
			const st = routineTimer.getStatus(this.activeRoutine);
			if (st === 'running') {
				await routineTimer.pause(this.activeRoutine.routineId);
			} else {
				await routineTimer.resume(this.activeRoutine.routineId);
			}
		}
	}

	async extend(extraMinutes = 5) {
		if (this.isBreakActive) {
			this.extendBreak(2);
			return;
		}
		if (this.activeRoutine) {
			await routineTimer.extendCountdown(this.activeRoutine.routineId, extraMinutes);
			return;
		}
		if (this.activeSession) {
			const targetId = this.activeSession.planItemId ?? this.activeSession.activityId;
			if (!targetId) return;
			await this.updateSessionPomodoroRemote(targetId, { extendMinutes: extraMinutes });
		}
	}

	async resetRoutine() {
		if (!this.activeRoutine) return;
		await routineTimer.reset(this.activeRoutine.routineId);
	}

	async discard() {
		if (this.activeRoutine) {
			const ok = await routineTimer.discard(this.activeRoutine.routineId);
			if (ok) this.open = false;
			return;
		}
		if (this.activeSession) {
			const ok = await timerFlow.discardSession(this.activeSession);
			if (ok) this.open = false;
		}
	}

	async stopOrComplete() {
		const t = this.target;
		if (!t) return;

		if (t.kind === 'ROUTINE') {
			const ok = await routineTimer.complete(t.routine.id, undefined, {
				name: t.routine.name,
				estimatedMinutes: t.routine.estimatedMinutes
			});
			if (ok) this.open = false;
			return;
		}

		if (this.activeSession) {
			const sess = this.activeSession;
			this.open = false;
			timerFlow.requestStop(sess);
		}
	}

	/**
	 * Saves & stops the current active focus block (whether completed at 00:00 or ended early)
	 * and immediately launches a Short or Long Pomodoro break with one-click resume.
	 */
	async finishBlockAndStartBreak(kind?: PomodoroBreakKind) {
		const t = this.target;
		if (!t || !this.isActive || this.busy) return;
		const resumeTarget: TimerDialogTarget = t;
		const wasCompleted = this.status === 'completed';

		this.busy = true;
		try {
			if (t.kind === 'ROUTINE') {
				const ok = await routineTimer.complete(t.routine.id, undefined, {
					name: t.routine.name,
					estimatedMinutes: t.routine.estimatedMinutes
				});
				if (!ok) return;
			} else if (this.activeSession) {
				const targetId = this.activeSession.planItemId ?? this.activeSession.activityId;
				if (!targetId) return;
				const activityName = this.activeSession.activityName;
				const res = await fetch(`/api/sessions/${targetId}/stop`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: '{}'
				});
				if (!res.ok) {
					toast.error(m.timer_stop_error());
					return;
				}
				toast.success(m.timer_stopped_toast({ name: activityName }));
				await invalidateAll();
			}

			// Count this block toward the cycle set if it wasn't already counted on natural 00:00 completion
			if (!wasCompleted) {
				this.recordCompletedCycle();
			}

			const resolvedKind = kind ?? this.nextBreakKind;
			const mins =
				resolvedKind === 'long' ? timerAlerts.longBreakMinutes : timerAlerts.shortBreakMinutes;
			const totalSeconds = Math.max(60, mins * 60);
			this.breakState = {
				kind: resolvedKind,
				endAtMs: Date.now() + totalSeconds * 1000,
				totalSeconds,
				resumeTarget
			};
			this.open = true;
		} finally {
			this.busy = false;
		}
	}

	extendBreak(extraMinutes = 2) {
		if (!this.breakState) return;
		const extraSec = Math.max(1, Math.round(extraMinutes)) * 60;
		const baseEnd = Math.max(Date.now(), this.breakState.endAtMs);
		this.breakState = {
			...this.breakState,
			endAtMs: baseEnd + extraSec * 1000,
			totalSeconds: this.breakState.totalSeconds + extraSec
		};
	}

	skipBreak() {
		this.breakState = null;
		this.open = false;
	}

	async resumeAfterBreak() {
		const resume = this.breakState?.resumeTarget ?? null;
		this.breakState = null;
		if (!resume) {
			this.open = false;
			return;
		}
		this.target = resume;
		this.draftMode = 'countdown';
		await this.start();
	}

	private async updateSessionPomodoroRemote(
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

export const timerDialog = new TimerDialogStore();
