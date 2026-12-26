import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import {
	computeCountdownSnapshot,
	computePomodoroCycles,
	computeTimerSnapshot,
	toEpochMs,
	type TimerStatus
} from '#lib/domain/timer.js';
import type { ActiveSessionView } from '#lib/server/services/session.service.js';
import type { ActiveRoutineTimerView } from '#lib/server/services/routine-timer.service.js';
import type { CompactTodoRef } from '#lib/server/services/todo.service.js';
import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
import { liveClock } from './clock.svelte.js';
import { routineTimer, type RoutineTimerTarget } from './routine-timer.svelte.js';
import { timerFlow } from './timer-flow.svelte.js';

export type TimerDialogMode = 'stopwatch' | 'countdown' | 'pomodoro';
export type TimerDialogStatus = 'idle' | TimerStatus;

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

/**
 * Client-tracked Pomodoro cycle & break state attached to an active DB session.
 * The DB session stays continuously open across breaks so the entire focus session
 * is recorded whole (with short breaks counted as part of the session).
 */
export interface ActivePomodoroMeta {
	targetKey: string;
	timerId?: string | null;
	enabled?: boolean;
	workMinutes: number;
	breakMinutes: number;
	currentCycle: number;
	totalCycles: number | null;
	cycleStartedElapsedSeconds: number;
	breakEndAtMs: number | null;
	breakTotalSeconds: number;
}

const PREFS_STORAGE_KEY = 'diem:timer-dialog-prefs:v2';
const POMO_SESSIONS_KEY = 'diem:pomo-active-sessions:v1';

interface StoredDialogPrefs {
	lastMode?: TimerDialogMode;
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

function loadPomodoroSessions(): Record<string, ActivePomodoroMeta> {
	if (typeof window === 'undefined') return {};
	try {
		const raw = window.localStorage.getItem(POMO_SESSIONS_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as unknown;
		return parsed && typeof parsed === 'object'
			? (parsed as Record<string, ActivePomodoroMeta>)
			: {};
	} catch {
		return {};
	}
}

function savePomodoroSessions(map: Record<string, ActivePomodoroMeta>) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(POMO_SESSIONS_KEY, JSON.stringify(map));
	} catch {
		// Ignore storage errors
	}
}

export function getSessionTargetKey(session: ActiveSessionView): string {
	if (session.planItemId) return `plan:${session.planItemId}`;
	if (session.activityId) return `act:${session.activityId}`;
	return `sess:${session.id}`;
}

export function getRoutineTargetKey(routineId: string): string {
	return `routine:${routineId}`;
}

function getDialogTargetKey(target: TimerDialogTarget | null): string | null {
	if (!target) return null;
	if (target.kind === 'ROUTINE') return getRoutineTargetKey(target.routine.id);
	if (target.kind === 'PLAN_ITEM') return `plan:${target.planItemId}`;
	return `act:${target.activityId}`;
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
	draftMode = $state<TimerDialogMode>('stopwatch');
	draftCountdownMinutes = $state(25);
	draftPomodoroWorkMinutes = $state(25);
	draftPomodoroBreakMinutes = $state(5);
	draftPomodoroCycles = $state<number | null>(null);
	selectedTodoId = $state<string>('__general__');
	newTodoTitle = $state('');
	draftCheckedIds = $state<string[]>([]);
	busy = $state(false);

	pomodoroByKey = $state<Record<string, ActivePomodoroMeta>>(loadPomodoroSessions());

	constructor() {
		const prefs = loadPrefs();
		if (
			prefs.lastMode === 'stopwatch' ||
			prefs.lastMode === 'countdown' ||
			prefs.lastMode === 'pomodoro'
		) {
			this.draftMode = prefs.lastMode;
		}
		this.draftPomodoroWorkMinutes = timerAlerts.pomodoroWorkMinutes;
		this.draftPomodoroBreakMinutes = timerAlerts.pomodoroBreakMinutes;
	}

	private persistPrefs() {
		savePrefs({ lastMode: this.draftMode });
	}

	private setPomodoroMeta(key: string, meta: ActivePomodoroMeta | null) {
		const next = { ...this.pomodoroByKey };
		if (meta) {
			next[key] = meta;
		} else {
			delete next[key];
		}
		this.pomodoroByKey = next;
		savePomodoroSessions(next);
	}

	private getStashedPomodoro(
		key: string,
		currentTimerId: string | null
	): ActivePomodoroMeta | null {
		const meta = this.pomodoroByKey[key];
		if (!meta) return null;
		if (meta.timerId && currentTimerId && meta.timerId !== currentTimerId) return null;
		return meta;
	}

	getPomodoroForSession(session: ActiveSessionView): ActivePomodoroMeta | null {
		if (session.mode !== 'countdown') return null;
		const meta = this.pomodoroByKey[getSessionTargetKey(session)];
		if (!meta || meta.enabled === false) return null;
		if (meta.timerId && meta.timerId !== session.id) return null;
		return meta;
	}

	getPomodoroForRoutine(routineId: string): ActivePomodoroMeta | null {
		const rt = routineTimer.getTimer(routineId);
		if (!rt || rt.mode !== 'countdown') return null;
		const meta = this.pomodoroByKey[getRoutineTargetKey(routineId)];
		if (!meta || meta.enabled === false) return null;
		if (meta.timerId && meta.timerId !== rt.id) return null;
		return meta;
	}

	getBreakSnapshotForMeta(meta: ActivePomodoroMeta | null, nowMs = liveClock.nowMs) {
		if (!meta || meta.breakEndAtMs === null) return null;
		return computeCountdownSnapshot({
			endAtMs: meta.breakEndAtMs,
			totalSeconds: meta.breakTotalSeconds,
			nowMs
		});
	}

	/** Active DB-backed Activity/PlanItem sessions currently running a countdown. */
	get activeCountdownSessions(): ActiveSessionView[] {
		return timerFlow.activeSessions.filter(
			(s) => s.mode === 'countdown' && s.targetSeconds !== null && s.targetSeconds > 0
		);
	}

	/** All active Pomodoro metas currently in a break across any running timer. */
	get activeBreaks(): ActivePomodoroMeta[] {
		const liveTimerIdByKey = new Map<string, string>([
			...timerFlow.activeSessions
				.filter((s) => s.mode === 'countdown')
				.map((s) => [getSessionTargetKey(s), s.id] as const),
			...routineTimer.activeTimers
				.filter((rt) => rt.mode === 'countdown')
				.map((rt) => [getRoutineTargetKey(rt.routineId), rt.id] as const)
		]);
		return Object.values(this.pomodoroByKey).filter((meta) => {
			if (meta.enabled === false || meta.breakEndAtMs === null) return false;
			const liveId = liveTimerIdByKey.get(meta.targetKey);
			if (!liveId) return false;
			if (meta.timerId && meta.timerId !== liveId) return false;
			return true;
		});
	}

	get targetKey(): string | null {
		return getDialogTargetKey(this.target);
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

	get activePomodoro(): ActivePomodoroMeta | null {
		if (this.activeSession) return this.getPomodoroForSession(this.activeSession);
		if (this.activeRoutine) return this.getPomodoroForRoutine(this.activeRoutine.routineId);
		return null;
	}

	get isBreakActive(): boolean {
		return this.activePomodoro !== null && this.activePomodoro.breakEndAtMs !== null;
	}

	get mode(): TimerDialogMode {
		if (this.isActive) {
			if (this.activePomodoro) return 'pomodoro';
			if (this.activeSession) return this.activeSession.mode;
			if (this.activeRoutine) return this.activeRoutine.mode;
		}
		return this.draftMode;
	}

	get durationMinutes(): number {
		if (this.activePomodoro) return this.activePomodoro.workMinutes;
		if (this.activeSession?.targetSeconds) {
			return Math.max(1, Math.round(this.activeSession.targetSeconds / 60));
		}
		if (this.activeRoutine?.targetSeconds) {
			return Math.max(1, Math.round(this.activeRoutine.targetSeconds / 60));
		}
		return this.draftMode === 'pomodoro'
			? this.draftPomodoroWorkMinutes
			: this.draftCountdownMinutes;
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
		if (!this.activeSnapshot) {
			const mins =
				this.draftMode === 'pomodoro' ? this.draftPomodoroWorkMinutes : this.draftCountdownMinutes;
			return Math.max(1, mins) * 60;
		}
		return this.activeSnapshot.remainingSeconds;
	}

	get progressPercent(): number {
		if (!this.activeSnapshot) return 0;
		if (this.isBreakActive) return this.breakProgressPercent;
		if (this.mode === 'stopwatch') {
			return Math.round(((this.activeSnapshot.elapsedSeconds % 60) / 60) * 100);
		}
		// For Pomodoro cycle 2+, compute progress relative to the current cycle's window
		const pomo = this.activePomodoro;
		const totalTarget = this.activeSession?.targetSeconds ?? this.activeRoutine?.targetSeconds ?? 0;
		if (pomo && totalTarget > pomo.cycleStartedElapsedSeconds) {
			const cycleSpan = Math.max(1, totalTarget - pomo.cycleStartedElapsedSeconds);
			const cycleElapsed = Math.max(
				0,
				this.activeSnapshot.elapsedSeconds - pomo.cycleStartedElapsedSeconds
			);
			return Math.min(100, Math.round((cycleElapsed / cycleSpan) * 100));
		}
		return this.activeSnapshot.progressPercent;
	}

	get breakSnapshot() {
		return this.getBreakSnapshotForMeta(this.activePomodoro, liveClock.nowMs);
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

	private initDraftPomodoroForEstimate(estimatedMinutes: number | null | undefined) {
		this.draftPomodoroWorkMinutes = timerAlerts.pomodoroWorkMinutes;
		this.draftPomodoroBreakMinutes = timerAlerts.pomodoroBreakMinutes;
		this.draftPomodoroCycles = computePomodoroCycles(
			estimatedMinutes,
			this.draftPomodoroWorkMinutes,
			this.draftPomodoroBreakMinutes
		);
	}

	openForActivity(opts: {
		activityId: string;
		title: string;
		focusLevel: FocusLevel;
		openTodos?: CompactTodoRef[];
		preselectedTodoId?: string | null;
		defaultMinutes?: number;
		initialMode?: TimerDialogMode;
	}) {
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
			const pomo = this.getPomodoroForSession(existing);
			this.draftMode = pomo ? 'pomodoro' : existing.mode;
			this.draftCountdownMinutes = existing.pomodoroDurationMinutes ?? opts.defaultMinutes ?? 25;
		} else {
			if (opts.initialMode) this.draftMode = opts.initialMode;
			this.draftCountdownMinutes = opts.defaultMinutes ?? 25;
			this.initDraftPomodoroForEstimate(opts.defaultMinutes);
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
		initialMode?: TimerDialogMode;
	}) {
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
			const pomo = this.getPomodoroForSession(existing);
			this.draftMode = pomo ? 'pomodoro' : existing.mode;
			this.draftCountdownMinutes = existing.pomodoroDurationMinutes ?? opts.defaultMinutes ?? 25;
		} else {
			if (opts.initialMode) this.draftMode = opts.initialMode;
			this.draftCountdownMinutes = opts.defaultMinutes ?? 25;
			this.initDraftPomodoroForEstimate(opts.defaultMinutes);
		}
		this.open = true;
	}

	openForRoutine(routine: RoutineTimerTarget, opts?: { initialMode?: TimerDialogMode }) {
		const existing = routineTimer.getTimer(routine.id);
		this.target = { kind: 'ROUTINE', routine };
		if (existing) {
			const pomo = this.getPomodoroForRoutine(routine.id);
			this.draftMode = pomo ? 'pomodoro' : existing.mode;
			this.draftCountdownMinutes = Math.max(1, Math.round(existing.targetSeconds / 60));
		} else {
			if (opts?.initialMode) this.draftMode = opts.initialMode;
			this.draftCountdownMinutes = Math.max(1, routine.estimatedMinutes || 10);
			this.initDraftPomodoroForEstimate(routine.estimatedMinutes);
			this.draftCheckedIds = [];
		}
		this.open = true;
	}

	openForActiveSession(session: ActiveSessionView) {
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

	openForTargetKey(targetKey: string) {
		const sess = timerFlow.activeSessions.find((s) => getSessionTargetKey(s) === targetKey);
		if (sess) {
			this.openForActiveSession(sess);
			return;
		}
		const rt = routineTimer.activeTimers.find(
			(t) => getRoutineTargetKey(t.routineId) === targetKey
		);
		if (rt) {
			this.openForActiveRoutine(rt.routineId);
		}
	}

	setCountdownMinutes(minutes: number) {
		if (this.isActive) return;
		const safe = Math.max(1, Math.min(240, Math.round(minutes)));
		if (Number.isFinite(safe)) {
			this.draftCountdownMinutes = safe;
		}
	}

	setPomodoroPreset(workMinutes: number, breakMinutes: number) {
		if (this.isActive) return;
		this.draftPomodoroWorkMinutes = Math.max(5, Math.min(120, Math.round(workMinutes)));
		this.draftPomodoroBreakMinutes = Math.max(1, Math.min(30, Math.round(breakMinutes)));
		const est =
			this.target?.kind === 'ROUTINE'
				? this.target.routine.estimatedMinutes
				: this.target?.defaultMinutes;
		this.draftPomodoroCycles = computePomodoroCycles(
			est,
			this.draftPomodoroWorkMinutes,
			this.draftPomodoroBreakMinutes
		);
	}

	adjustPomodoroCycles(delta: -1 | 1) {
		if (this.isActive) return;
		const current = this.draftPomodoroCycles ?? 1;
		const next = Math.max(1, Math.min(16, current + delta));
		this.draftPomodoroCycles = next;
	}

	async setMode(nextMode: TimerDialogMode) {
		if (!this.isActive) {
			this.draftMode = nextMode;
			this.persistPrefs();
			return;
		}
		if (this.mode === nextMode || !this.targetKey) return;

		const key = this.targetKey;
		const currentTimerId = this.activeSession?.id ?? this.activeRoutine?.id ?? null;
		const currentElapsed = this.elapsedSeconds;
		const currentDbMode = this.activeSession?.mode ?? this.activeRoutine?.mode;
		const currentTargetSeconds =
			this.activeSession?.targetSeconds ?? this.activeRoutine?.targetSeconds ?? null;

		// 1. Switching INTO Pomodoro
		if (nextMode === 'pomodoro') {
			const stashed = this.getStashedPomodoro(key, currentTimerId);

			// Returning to a stashed Pomodoro on the same active timer: preserve remaining time & cycle!
			if (stashed && currentTargetSeconds !== null && currentTargetSeconds > 0) {
				const ok =
					currentDbMode === 'countdown'
						? true
						: this.activeRoutine
							? await routineTimer.setModeForRoutine(this.activeRoutine.routineId, 'countdown')
							: this.activeSession
								? await this.updateSessionPomodoroRemote(
										this.activeSession.planItemId ?? this.activeSession.activityId!,
										{ resumeCountdown: true, durationMinutes: stashed.workMinutes }
									)
								: false;
				if (ok) {
					this.setPomodoroMeta(key, {
						...stashed,
						timerId: currentTimerId,
						enabled: true
					});
				}
				return;
			}

			// First time enabling Pomodoro on an already-running Stopwatch or Countdown session:
			// keep elapsed time counting toward cycle 1 if we haven't already exceeded workMinutes.
			const workMins = timerAlerts.pomodoroWorkMinutes;
			const breakMins = timerAlerts.pomodoroBreakMinutes;
			const est =
				this.target?.kind === 'ROUTINE'
					? this.target.routine.estimatedMinutes
					: this.target?.defaultMinutes;
			const alreadyPastFirstBlock = currentElapsed >= workMins * 60;

			const ok = this.activeRoutine
				? await routineTimer.setModeForRoutine(
						this.activeRoutine.routineId,
						'countdown',
						workMins,
						alreadyPastFirstBlock
					)
				: this.activeSession
					? await this.updateSessionPomodoroRemote(
							this.activeSession.planItemId ?? this.activeSession.activityId!,
							{ durationMinutes: workMins, resetFromNow: alreadyPastFirstBlock }
						)
					: false;
			if (ok) {
				this.setPomodoroMeta(key, {
					targetKey: key,
					timerId: currentTimerId,
					enabled: true,
					workMinutes: workMins,
					breakMinutes: breakMins,
					currentCycle: 1,
					totalCycles: computePomodoroCycles(est, workMins, breakMins),
					cycleStartedElapsedSeconds: alreadyPastFirstBlock ? currentElapsed : 0,
					breakEndAtMs: null,
					breakTotalSeconds: breakMins * 60
				});
			}
			return;
		}

		// 2. Switching to Countdown when DB is already in countdown with a valid target -> instant, zero reset
		if (
			nextMode === 'countdown' &&
			currentDbMode === 'countdown' &&
			currentTargetSeconds !== null &&
			currentTargetSeconds > 0
		) {
			if (this.activePomodoro) {
				this.setPomodoroMeta(key, {
					...this.activePomodoro,
					timerId: currentTimerId,
					enabled: false
				});
			}
			return;
		}

		// 3. Switching DB mode between stopwatch and countdown (preserving targetSeconds)
		const prevPomodoro = this.activePomodoro;
		let ok = false;

		if (this.activeRoutine) {
			ok = await routineTimer.setModeForRoutine(this.activeRoutine.routineId, nextMode);
		} else if (this.activeSession) {
			const targetId = this.activeSession.planItemId ?? this.activeSession.activityId;
			if (!targetId) return;
			ok = await this.updateSessionPomodoroRemote(
				targetId,
				nextMode === 'countdown'
					? { resumeCountdown: true, durationMinutes: this.draftCountdownMinutes }
					: { clear: true }
			);
		}

		if (ok && prevPomodoro) {
			this.setPomodoroMeta(key, {
				...prevPomodoro,
				timerId: currentTimerId,
				enabled: false
			});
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
		this.persistPrefs();

		const mode = this.draftMode;
		const key = getDialogTargetKey(t)!;
		const isPomodoro = mode === 'pomodoro';
		const dbMode = mode === 'stopwatch' ? 'stopwatch' : 'countdown';
		const mins = isPomodoro ? this.draftPomodoroWorkMinutes : this.draftCountdownMinutes;

		if (isPomodoro) {
			this.setPomodoroMeta(key, {
				targetKey: key,
				timerId: null,
				enabled: true,
				workMinutes: this.draftPomodoroWorkMinutes,
				breakMinutes: this.draftPomodoroBreakMinutes,
				currentCycle: 1,
				totalCycles: this.draftPomodoroCycles,
				cycleStartedElapsedSeconds: 0,
				breakEndAtMs: null,
				breakTotalSeconds: this.draftPomodoroBreakMinutes * 60
			});
		} else {
			this.setPomodoroMeta(key, null);
		}

		if (t.kind === 'ROUTINE') {
			await routineTimer.start(t.routine, {
				mode: dbMode,
				targetMinutes: dbMode === 'countdown' ? mins : undefined,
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
				pomodoroMinutes: dbMode === 'countdown' ? mins : null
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
			pomodoroMinutes: dbMode === 'countdown' ? mins : null
		});
	}

	/**
	 * In Pomodoro mode, pressing Pause starts the inter-cycle break directly while keeping
	 * the DB session continuously open (breaks are counted as part of the full session).
	 * In Stopwatch / Countdown mode, pauses/resumes the timer normally.
	 */
	async togglePause() {
		if (this.activePomodoro) {
			if (this.isBreakActive) {
				await this.startNextPomodoroCycle();
			} else {
				this.startPomodoroBreak();
			}
			return;
		}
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

	/** Triggers a break for a specific active Pomodoro session (usable from pills/strip too). */
	startPomodoroBreakForKey(targetKey: string) {
		const meta = this.pomodoroByKey[targetKey];
		if (!meta || meta.enabled === false) return;
		const sess = timerFlow.activeSessions.find((s) => getSessionTargetKey(s) === targetKey);
		const rt = routineTimer.activeTimers.find(
			(t) => getRoutineTargetKey(t.routineId) === targetKey
		);
		const timerId = sess?.id ?? rt?.id ?? meta.timerId ?? null;
		const totalSeconds = Math.max(60, meta.breakMinutes * 60);
		this.setPomodoroMeta(targetKey, {
			...meta,
			timerId,
			enabled: true,
			breakEndAtMs: Date.now() + totalSeconds * 1000,
			breakTotalSeconds: totalSeconds
		});
	}

	startPomodoroBreak() {
		if (!this.activePomodoro) return;
		this.startPomodoroBreakForKey(this.activePomodoro.targetKey);
	}

	/** Ends the current break and launches a fresh Pomodoro focus cycle on the same continuous session. */
	async startNextPomodoroCycleForKey(targetKey: string) {
		const meta = this.pomodoroByKey[targetKey];
		if (!meta || this.busy) return;

		const sess = timerFlow.activeSessions.find((s) => getSessionTargetKey(s) === targetKey);
		const rt = routineTimer.activeTimers.find(
			(t) => getRoutineTargetKey(t.routineId) === targetKey
		);

		if (sess) {
			const targetId = sess.planItemId ?? sess.activityId;
			if (!targetId) return;
			const currentElapsed = this.getSnapshotForSession(sess, Date.now()).elapsedSeconds;
			const ok = await this.updateSessionPomodoroRemote(targetId, {
				durationMinutes: meta.workMinutes,
				resetFromNow: true
			});
			if (ok) {
				this.setPomodoroMeta(targetKey, {
					...meta,
					timerId: sess.id,
					enabled: true,
					currentCycle: meta.currentCycle + 1,
					cycleStartedElapsedSeconds: currentElapsed,
					breakEndAtMs: null
				});
			}
			return;
		}

		if (rt) {
			const currentElapsed = routineTimer.getElapsedSeconds(rt, Date.now());
			const ok = await routineTimer.setModeForRoutine(
				rt.routineId,
				'countdown',
				meta.workMinutes,
				true
			);
			if (ok) {
				this.setPomodoroMeta(targetKey, {
					...meta,
					timerId: rt.id,
					enabled: true,
					currentCycle: meta.currentCycle + 1,
					cycleStartedElapsedSeconds: currentElapsed,
					breakEndAtMs: null
				});
			}
		}
	}

	async startNextPomodoroCycle() {
		if (!this.activePomodoro) return;
		await this.startNextPomodoroCycleForKey(this.activePomodoro.targetKey);
	}

	extendBreak(extraMinutes = 2) {
		const meta = this.activePomodoro;
		if (!meta || meta.breakEndAtMs === null) return;
		const extraSec = Math.max(1, Math.round(extraMinutes)) * 60;
		const baseEnd = Math.max(Date.now(), meta.breakEndAtMs);
		this.setPomodoroMeta(meta.targetKey, {
			...meta,
			breakEndAtMs: baseEnd + extraSec * 1000,
			breakTotalSeconds: meta.breakTotalSeconds + extraSec
		});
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

	clearPomodoroForSession(session: ActiveSessionView) {
		this.setPomodoroMeta(getSessionTargetKey(session), null);
	}

	clearPomodoroForRoutine(routineId: string) {
		this.setPomodoroMeta(getRoutineTargetKey(routineId), null);
	}

	async discard() {
		if (this.activeRoutine) {
			const rid = this.activeRoutine.routineId;
			const ok = await routineTimer.discard(rid);
			if (ok) {
				this.clearPomodoroForRoutine(rid);
				this.open = false;
			}
			return;
		}
		if (this.activeSession) {
			const sess = this.activeSession;
			const ok = await timerFlow.discardSession(sess);
			if (ok) {
				this.clearPomodoroForSession(sess);
				this.open = false;
			}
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
			if (ok) {
				this.clearPomodoroForRoutine(t.routine.id);
				this.open = false;
			}
			return;
		}

		if (this.activeSession) {
			const sess = this.activeSession;
			this.open = false;
			timerFlow.requestStop(sess);
		}
	}

	private async updateSessionPomodoroRemote(
		targetId: string,
		body: {
			durationMinutes?: number;
			extendMinutes?: number;
			clear?: boolean;
			resumeCountdown?: boolean;
			resetFromNow?: boolean;
		}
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
