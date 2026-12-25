<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import Check from '@lucide/svelte/icons/check';
	import Clock from '@lucide/svelte/icons/clock';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Square from '@lucide/svelte/icons/square';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
	import { createCompletionTracker, toEpochMs } from '#lib/domain/timer.js';
	import { createModalKeymap } from '#lib/shortcuts/dialog.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { formatClock, formatMinSec } from '#lib/utils/duration.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	const BASE_PRESETS = [15, 25, 45, 50];
	const RADIUS = 54;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	const sessionCompletionTracker = createCompletionTracker();
	const routineCompletionTracker = createCompletionTracker();
	const breakCompletionTracker = createCompletionTracker();

	let dialogContentEl = $state<HTMLElement | null>(null);

	let target = $derived(timerDialog.target);
	let isRoutine = $derived(target?.kind === 'ROUTINE');
	let routine = $derived(target?.kind === 'ROUTINE' ? target.routine : null);
	let focusMeta = $derived.by(() => {
		if (!target) return null;
		const level = target.kind === 'ROUTINE' ? target.routine.focusLevel : target.focusLevel;
		return getFocusMeta(level);
	});

	let titleText = $derived.by(() => {
		if (!target) return '';
		return target.kind === 'ROUTINE' ? target.routine.name : target.title;
	});

	let durationPresets = $derived.by(() => {
		const extra =
			target?.kind === 'ROUTINE'
				? target.routine.estimatedMinutes
				: (target?.defaultMinutes ?? null);
		const list = [...BASE_PRESETS];
		if (extra && extra > 0 && extra <= 240 && !list.includes(extra)) {
			list.push(extra);
		}
		return list.sort((a, b) => a - b).slice(0, 5);
	});

	let activeProgress = $derived(
		timerDialog.isBreakActive ? timerDialog.breakProgressPercent : timerDialog.progressPercent
	);
	let dashOffset = $derived(CIRCUMFERENCE * (1 - activeProgress / 100));

	let displayClock = $derived.by(() => {
		if (timerDialog.isBreakActive) {
			return formatMinSec(timerDialog.breakRemainingSeconds);
		}
		if (timerDialog.mode === 'countdown') {
			const sec = timerDialog.remainingSeconds;
			return sec >= 3600 ? formatClock(sec) : formatMinSec(sec);
		}
		return formatClock(timerDialog.elapsedSeconds);
	});

	let busy = $derived(
		timerDialog.busy ||
			timerFlow.busy ||
			(routine !== null && routineTimer.busyRoutineId === routine.id)
	);

	let showTodoPicker = $derived(
		!timerDialog.isBreakActive &&
			!timerDialog.isActive &&
			target?.kind === 'ACTIVITY' &&
			target.preselectedTodoId === undefined &&
			target.openTodos.length > 0
	);

	let routineCheckedIdSet = $derived(
		new Set(
			timerDialog.activeRoutine
				? timerDialog.activeRoutine.checkedItemIds
				: timerDialog.draftCheckedIds
		)
	);

	let showCycleBadge = $derived(
		timerDialog.isBreakActive ||
			(timerDialog.mode === 'countdown' && timerDialog.pomodoroBreaksEnabled)
	);

	let cycleBadgeLabel = $derived.by(() => {
		if (!showCycleBadge) return null;
		const total = timerDialog.cyclesBeforeLongBreak;
		const completed = timerDialog.completedCyclesToday;
		const current =
			timerDialog.status === 'running' || timerDialog.status === 'paused'
				? (completed % total) + 1
				: completed === 0
					? 0
					: ((completed - 1) % total) + 1;
		return current > 0
			? m.pomodoro_cycle_badge({ current: String(current), total: String(total) })
			: null;
	});

	let breakActionLabel = $derived(
		timerDialog.nextBreakKind === 'long'
			? m.pomodoro_save_long_break({ minutes: String(timerDialog.nextBreakMinutes) })
			: m.pomodoro_save_short_break({ minutes: String(timerDialog.nextBreakMinutes) })
	);

	let earlyBreakLabel = $derived(
		timerDialog.nextBreakKind === 'long'
			? m.pomodoro_finish_long_break({ minutes: String(timerDialog.nextBreakMinutes) })
			: m.pomodoro_finish_short_break({ minutes: String(timerDialog.nextBreakMinutes) })
	);

	function triggerPrimaryAction() {
		if (busy) return;
		if (timerDialog.isBreakActive) {
			void timerDialog.resumeAfterBreak();
			return;
		}
		if (!timerDialog.isActive) {
			void timerDialog.start();
			return;
		}
		if (timerDialog.status === 'completed' && timerDialog.pomodoroBreaksEnabled) {
			void timerDialog.finishBlockAndStartBreak();
			return;
		}
		void timerDialog.stopOrComplete();
	}

	async function handleToggleNotif() {
		const next = !timerAlerts.notificationsEnabled;
		const ok = await timerAlerts.setNotificationsEnabled(next);
		if (next && !ok) {
			toast.error(m.settings_pomodoro_notif_denied_toast());
		}
	}

	const handleDialogKeydown = createModalKeymap([
		{ keys: 'Mod+Enter', run: triggerPrimaryAction },
		{
			keys: ['ArrowLeft', 'H'],
			when: () => !timerDialog.isBreakActive && !busy,
			run: () => void timerDialog.setMode('stopwatch')
		},
		{
			keys: ['ArrowRight', 'L'],
			when: () => !timerDialog.isBreakActive && !busy,
			run: () => void timerDialog.setMode('countdown')
		},
		{
			keys: 'Space',
			when: () => !timerDialog.isBreakActive && !busy,
			run: () => {
				if (timerDialog.isActive) {
					void timerDialog.togglePause();
				} else {
					void timerDialog.start();
				}
			}
		},
		{
			keys: ['+', '='],
			when: () =>
				!busy &&
				(timerDialog.isBreakActive || (timerDialog.isActive && timerDialog.mode === 'countdown')),
			run: () => void timerDialog.extend(5)
		},
		{ keys: 'Enter', run: triggerPrimaryAction }
	]);

	// 1. Notify once when an Activity / Plan-Item countdown reaches zero
	$effect(() => {
		const sessions = timerDialog.activeCountdownSessions.filter((s) => s.segmentStartedAt !== null);
		if (sessions.length === 0) {
			sessionCompletionTracker.evaluate([]);
			return;
		}
		const now = liveClock.nowMs;
		const byKey: Record<string, (typeof sessions)[number]> = {};
		const items = sessions.flatMap((s) => {
			const endMs = toEpochMs(s.pomodoroEndAt);
			if (endMs === null) return [];
			const key = `${s.id}:${s.targetSeconds}`;
			byKey[key] = s;
			return [
				{
					key,
					remainingSeconds: timerDialog.getSnapshotForSession(s, now).remainingSeconds,
					overdueSeconds: Math.max(0, (now - endMs) / 1000)
				}
			];
		});
		for (const key of sessionCompletionTracker.evaluate(items)) {
			const s = byKey[key];
			if (!s) continue;
			if (timerDialog.pomodoroBreaksActivity) {
				timerDialog.recordCompletedCycle();
			}
			timerAlerts.playChime('work_done');
			const toastMsg = m.pomodoro_finished_toast({ name: s.activityName });
			timerAlerts.sendNotification(m.timer_dialog_title(), toastMsg, `timer-work-${s.id}`);
			toast.success(toastMsg);
			timerDialog.openForActiveSession(s);
		}
	});

	// 2. Notify once when a Routine countdown reaches zero
	$effect(() => {
		const countdowns = routineTimer.activeTimers.filter(
			(t) => t.mode === 'countdown' && t.segmentStartedAt !== null
		);
		if (countdowns.length === 0) {
			routineCompletionTracker.evaluate([]);
			return;
		}
		const now = liveClock.nowMs;
		const byKey: Record<string, (typeof countdowns)[number]> = {};
		const items = countdowns.map((t) => {
			const snap = routineTimer.getSnapshot(t, now);
			const key = `${t.routineId}:${t.targetSeconds}`;
			byKey[key] = t;
			return {
				key,
				remainingSeconds: snap.remainingSeconds,
				overdueSeconds: Math.max(0, snap.elapsedSeconds - t.targetSeconds)
			};
		});
		for (const key of routineCompletionTracker.evaluate(items)) {
			const t = byKey[key];
			if (!t) continue;
			if (timerDialog.pomodoroBreaksRoutine) {
				timerDialog.recordCompletedCycle();
			}
			timerAlerts.playChime('work_done');
			const msg = m.routine_timer_countdown_finished({ name: t.routineName });
			timerAlerts.sendNotification(t.routineName, msg, `routine-${t.routineId}`);
			toast.success(msg);
			timerDialog.openForActiveRoutine(t.routineId);
		}
	});

	// 3. Notify once when a Pomodoro break reaches zero
	$effect(() => {
		const br = timerDialog.breakState;
		if (!br) {
			breakCompletionTracker.evaluate([]);
			return;
		}
		const now = liveClock.nowMs;
		const key = `break:${br.endAtMs}:${br.totalSeconds}`;
		const triggered = breakCompletionTracker.evaluate([
			{
				key,
				remainingSeconds: timerDialog.breakRemainingSeconds,
				overdueSeconds: Math.max(0, (now - br.endAtMs) / 1000)
			}
		]);
		if (triggered.length > 0) {
			timerAlerts.playChime('break_done');
			const msg = m.pomodoro_break_finished_toast();
			timerAlerts.sendNotification(m.timer_dialog_title(), msg, 'pomo-break');
			toast.success(msg);
			timerDialog.open = true;
		}
	});
</script>

<Dialog.Root bind:open={timerDialog.open}>
	<Dialog.Content
		bind:ref={dialogContentEl}
		tabindex={-1}
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			dialogContentEl?.focus();
		}}
		onkeydown={handleDialogKeydown}
		class="sm:max-w-md"
	>
		{#if timerDialog.isBreakActive || target}
			<Dialog.Header>
				<div class="flex items-center justify-between gap-2 pr-6">
					<div class="flex flex-wrap items-center gap-1.5">
						<Dialog.Title class="truncate">
							{#if timerDialog.isBreakActive}
								{timerDialog.breakState?.kind === 'long'
									? m.pomodoro_break_long_label()
									: m.pomodoro_break_short_label()}
							{:else}
								{titleText}
							{/if}
						</Dialog.Title>

						{#if timerDialog.isBreakActive}
							<Badge variant="secondary" class="text-xs text-emerald-600 dark:text-emerald-400">
								<Coffee class="mr-1 size-3" />
								{timerDialog.breakStatus === 'completed'
									? m.common_done()
									: m.pomodoro_break_active_badge()}
							</Badge>
						{:else if timerDialog.status === 'running'}
							<Badge
								variant="outline"
								class="gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300"
							>
								<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
								{m.routine_timer_status_tracking()}
							</Badge>
						{:else if timerDialog.status === 'paused'}
							<Badge variant="secondary" class="text-xs text-muted-foreground">
								{m.active_sessions_paused()}
							</Badge>
						{:else if timerDialog.status === 'completed'}
							<Badge
								variant="outline"
								class="border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300"
							>
								{m.active_sessions_block_complete()}
							</Badge>
						{:else if focusMeta}
							<Badge variant="outline" class="gap-1.5 text-xs {focusMeta.badgeClass}">
								<span class="size-1.5 rounded-full {focusMeta.dotClass}"></span>
								{focusMeta.label}
							</Badge>
						{/if}

						{#if cycleBadgeLabel}
							<Badge variant="outline" class="text-xs font-normal tabular-nums">
								{cycleBadgeLabel}
							</Badge>
						{/if}
					</div>

					<div class="flex shrink-0 items-center gap-0.5">
						<Button
							type="button"
							variant="ghost"
							size="icon-xs"
							onclick={() => timerAlerts.setSoundEnabled(!timerAlerts.soundEnabled)}
							aria-label={m.settings_pomodoro_sound_label()}
							title={m.settings_pomodoro_sound_label()}
						>
							{#if timerAlerts.soundEnabled}
								<Volume2 class="size-3.5 text-muted-foreground" />
							{:else}
								<VolumeX class="size-3.5 text-muted-foreground/50" />
							{/if}
						</Button>
						{#if timerAlerts.notificationPermission !== 'unsupported'}
							<Button
								type="button"
								variant="ghost"
								size="icon-xs"
								disabled={timerAlerts.notificationPermission === 'denied'}
								onclick={() => void handleToggleNotif()}
								aria-label={m.settings_pomodoro_notif_label()}
								title={m.settings_pomodoro_notif_label()}
							>
								{#if timerAlerts.notificationsEnabled}
									<Bell class="size-3.5 text-muted-foreground" />
								{:else}
									<BellOff class="size-3.5 text-muted-foreground/50" />
								{/if}
							</Button>
						{/if}
					</div>
				</div>

				{#if timerDialog.isBreakActive}
					<Dialog.Description class="truncate">
						{#if timerDialog.breakState?.resumeTarget}
							{m.pomodoro_break_next_up({
								name:
									timerDialog.breakState.resumeTarget.kind === 'ROUTINE'
										? timerDialog.breakState.resumeTarget.routine.name
										: timerDialog.breakState.resumeTarget.title
							})}
						{:else}
							{m.pomodoro_break_recharge_hint()}
						{/if}
					</Dialog.Description>
				{:else if routine?.description}
					<Dialog.Description>{routine.description}</Dialog.Description>
				{:else if routine?.activityName}
					<Dialog.Description class="inline-flex items-center gap-1.5 text-xs">
						<Link2 class="size-3" />
						{m.routine_timer_logs_to_activity({ activity: routine.activityName })}
					</Dialog.Description>
				{:else if timerDialog.activeSession?.todoTitle}
					<Dialog.Description class="truncate">
						{timerDialog.activeSession.todoTitle}
					</Dialog.Description>
				{/if}
			</Dialog.Header>

			<div class="space-y-4 py-2">
				{#if !timerDialog.isBreakActive}
					<Tabs.Root
						value={timerDialog.mode}
						onValueChange={(v) => {
							void timerDialog.setMode(v === 'countdown' ? 'countdown' : 'stopwatch');
						}}
					>
						<Tabs.List class="grid w-full grid-cols-2">
							<Tabs.Trigger value="stopwatch" disabled={busy}>
								{m.routine_timer_mode_stopwatch()}
							</Tabs.Trigger>
							<Tabs.Trigger value="countdown" disabled={busy}>
								{m.routine_timer_mode_countdown({ minutes: String(timerDialog.durationMinutes) })}
							</Tabs.Trigger>
						</Tabs.List>
					</Tabs.Root>

					{#if timerDialog.mode === 'countdown' && !timerDialog.isActive}
						<div class="space-y-2.5">
							<div class="flex flex-wrap items-center justify-center gap-1.5">
								{#each durationPresets as mins (mins)}
									<Button
										type="button"
										size="xs"
										variant={timerDialog.draftMinutes === mins ? 'default' : 'outline'}
										onclick={() => timerDialog.setDuration(mins)}
									>
										{mins}m
									</Button>
								{/each}
								<Input
									type="number"
									min={1}
									max={240}
									value={timerDialog.draftMinutes}
									onchange={(e) =>
										timerDialog.setDuration(Number((e.currentTarget as HTMLInputElement).value))}
									aria-label={m.picker_duration_label()}
									class="h-7 w-16 text-center text-xs tabular-nums"
								/>
							</div>

							<div
								class="flex items-center justify-between rounded-xl border bg-muted/20 px-3 py-2"
							>
								<Label
									for="timer-pomo-breaks-switch"
									class="flex cursor-pointer items-center gap-2 text-xs font-medium"
								>
									<Coffee class="size-3.5 text-muted-foreground" />
									<span>{m.timer_pomodoro_breaks_toggle()}</span>
									<span class="font-normal text-muted-foreground tabular-nums">
										({timerAlerts.shortBreakMinutes}m / {timerAlerts.longBreakMinutes}m)
									</span>
								</Label>
								<Switch
									id="timer-pomo-breaks-switch"
									checked={timerDialog.pomodoroBreaksEnabled}
									onCheckedChange={(v) => timerDialog.setPomodoroBreaksEnabled(Boolean(v))}
								/>
							</div>
						</div>
					{/if}
				{/if}

				<!-- Progress Ring -->
				<div class="flex flex-col items-center gap-4">
					<div class="relative flex size-36 items-center justify-center">
						<svg class="size-full -rotate-90" viewBox="0 0 128 128">
							<circle
								cx="64"
								cy="64"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="6"
								class="text-muted"
							/>
							<circle
								cx="64"
								cy="64"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="6"
								stroke-linecap="round"
								stroke-dasharray={CIRCUMFERENCE}
								stroke-dashoffset={dashOffset}
								class="{timerDialog.isBreakActive || timerDialog.mode === 'stopwatch'
									? 'text-emerald-500'
									: 'text-amber-500'} transition-[stroke-dashoffset] duration-300"
							/>
						</svg>
						<div class="absolute flex flex-col items-center">
							<span class="text-2xl font-semibold tracking-tight tabular-nums">
								{displayClock}
							</span>
							{#if timerDialog.isBreakActive && timerDialog.breakStatus === 'completed'}
								<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
									{m.pomodoro_break_done_label()}
								</span>
							{:else if !timerDialog.isBreakActive && timerDialog.status === 'completed'}
								<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
									{m.active_sessions_times_up()}
								</span>
							{:else if !timerDialog.isBreakActive && timerDialog.mode === 'countdown' && timerDialog.elapsedSeconds > 0}
								<span class="text-xs text-muted-foreground tabular-nums">
									{m.routine_timer_elapsed({ time: formatMinSec(timerDialog.elapsedSeconds) })}
								</span>
							{/if}
						</div>
					</div>

					<!-- Primary Actions -->
					{#if timerDialog.isBreakActive}
						<div class="flex w-full items-center gap-2">
							<Button type="button" variant="outline" onclick={() => timerDialog.extendBreak(2)}>
								<Plus class="size-4" />
								2m
							</Button>
							<Button
								type="button"
								class="flex-1"
								disabled={busy}
								onclick={() => void timerDialog.resumeAfterBreak()}
							>
								<Play class="size-4" />
								{timerDialog.breakState?.resumeTarget
									? m.pomodoro_break_resume_work()
									: m.pomodoro_break_end_btn()}
							</Button>
						</div>
					{:else if !timerDialog.isActive}
						<Button
							type="button"
							class="w-full"
							disabled={busy}
							onclick={() => void timerDialog.start()}
						>
							<Play class="size-4 fill-current" />
							{timerDialog.mode === 'countdown'
								? m.pomodoro_start_session({ minutes: String(timerDialog.draftMinutes) })
								: m.activities_start()}
							<Kbd.Root
								class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
							>
								↵
							</Kbd.Root>
						</Button>
					{:else if timerDialog.status === 'completed' && timerDialog.pomodoroBreaksEnabled}
						<div class="flex w-full flex-col gap-2">
							<Button
								type="button"
								class="w-full"
								disabled={busy}
								onclick={() => void timerDialog.finishBlockAndStartBreak()}
							>
								<Coffee class="size-4" />
								{breakActionLabel}
							</Button>
							<div class="flex w-full items-center gap-2">
								<Button
									type="button"
									variant="outline"
									class="flex-1"
									disabled={busy}
									onclick={() => void timerDialog.extend(5)}
								>
									<Plus class="size-4" />
									5m
								</Button>
								{#if isRoutine}
									<Button
										type="button"
										class="flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
										disabled={busy}
										onclick={() => void timerDialog.stopOrComplete()}
									>
										<Check class="size-4" />
										{m.routines_quick_complete()}
									</Button>
								{:else}
									<Button
										type="button"
										variant="destructive"
										class="flex-1"
										disabled={busy}
										onclick={() => void timerDialog.stopOrComplete()}
									>
										<Square class="size-3.5 fill-current" />
										{m.pomodoro_stop_save()}
									</Button>
								{/if}
							</div>
						</div>
					{:else}
						<div class="flex w-full flex-wrap items-center justify-center gap-2">
							<Button
								type="button"
								variant="outline"
								disabled={busy}
								onclick={() => void timerDialog.togglePause()}
							>
								{#if timerDialog.status === 'paused'}
									<Play class="size-3.5 fill-current" />
									{m.pomodoro_resume()}
								{:else}
									<Pause class="size-3.5" />
									{m.pomodoro_pause()}
								{/if}
							</Button>

							{#if timerDialog.mode === 'countdown'}
								<Button
									type="button"
									variant="outline"
									disabled={busy}
									onclick={() => void timerDialog.extend(5)}
								>
									<Plus class="size-3.5" />
									5m
								</Button>
							{/if}

							{#if isRoutine}
								<Button
									type="button"
									size="icon-sm"
									variant="outline"
									disabled={busy}
									onclick={() => void timerDialog.resetRoutine()}
									aria-label={m.pomodoro_reset()}
									title={m.pomodoro_reset()}
								>
									<RotateCcw class="size-3.5" />
								</Button>
								<Button
									type="button"
									class="flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
									disabled={busy}
									onclick={() => void timerDialog.stopOrComplete()}
								>
									<Check class="size-4" />
									{m.routines_quick_complete()}
								</Button>
							{:else}
								<Button
									type="button"
									variant="destructive"
									class="flex-1"
									disabled={busy}
									onclick={() => void timerDialog.stopOrComplete()}
								>
									<Square class="size-3.5 fill-current" />
									{m.pomodoro_stop_save()}
								</Button>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Contextual Panel 1: Activity Todo Picker (only before starting, when open todos exist) -->
				{#if showTodoPicker && target?.kind === 'ACTIVITY'}
					<div class="space-y-2 rounded-xl border bg-muted/15 p-3">
						<p class="text-xs font-medium text-muted-foreground">{m.start_session_desc()}</p>
						<div class="max-h-36 space-y-1 overflow-y-auto pr-0.5">
							{#each target.openTodos as todo (todo.id)}
								<button
									type="button"
									onclick={() => {
										timerDialog.selectedTodoId = todo.id;
										timerDialog.newTodoTitle = '';
									}}
									class="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors {timerDialog.selectedTodoId ===
										todo.id && !timerDialog.newTodoTitle.trim()
										? 'border-foreground bg-muted/70 font-medium'
										: 'border-transparent hover:bg-muted/40'}"
								>
									<span class="min-w-0 flex-1 truncate">{todo.title}</span>
									{#if todo.estimatedMinutes}
										<span
											class="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground tabular-nums"
										>
											<Clock class="size-3" />~{todo.estimatedMinutes}m
										</span>
									{/if}
								</button>
							{/each}
							<button
								type="button"
								onclick={() => {
									timerDialog.selectedTodoId = '__general__';
									timerDialog.newTodoTitle = '';
								}}
								class="flex w-full items-center rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors {timerDialog.selectedTodoId ===
									'__general__' && !timerDialog.newTodoTitle.trim()
									? 'border-foreground bg-muted/70 font-medium'
									: 'border-transparent text-muted-foreground hover:bg-muted/40'}"
							>
								{m.start_session_general()}
							</button>
						</div>
						<Input
							id="timer-quick-new-todo"
							bind:value={timerDialog.newTodoTitle}
							maxlength={180}
							placeholder={m.start_session_new_todo()}
							class="h-8 text-xs"
						/>
					</div>
				{/if}

				<!-- Contextual Panel 2: Routine Checklist -->
				{#if !timerDialog.isBreakActive && routine && routine.checklistItems.length > 0}
					<div class="space-y-2 rounded-xl border p-3">
						<p class="text-xs font-medium text-muted-foreground">{m.routines_checklist()}</p>
						<div class="space-y-2">
							{#each routine.checklistItems as item (item.id)}
								{@const isChecked = routineCheckedIdSet.has(item.id)}
								<label class="flex cursor-pointer items-center gap-2.5 text-sm">
									<Checkbox
										checked={isChecked}
										onCheckedChange={(val) => {
											timerDialog.toggleRoutineStep(item.id, Boolean(val));
										}}
									/>
									<span class={isChecked ? 'text-muted-foreground line-through' : ''}>
										{item.label}
									</span>
								</label>
							{/each}
						</div>
					</div>
				{/if}
			</div>

			<Dialog.Footer class="flex-wrap gap-2 sm:justify-between">
				{#if timerDialog.isBreakActive}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="text-muted-foreground"
						onclick={() => timerDialog.skipBreak()}
					>
						<SkipForward class="size-3.5" />
						{m.pomodoro_break_skip()}
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => (timerDialog.open = false)}
					>
						{m.pomodoro_minimize()}
					</Button>
				{:else if !timerDialog.isActive}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onclick={() => (timerDialog.open = false)}
					>
						{m.common_cancel()}
					</Button>
				{:else}
					<div class="flex flex-wrap items-center gap-1">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={busy}
							class="text-muted-foreground hover:text-destructive"
							onclick={() => void timerDialog.discard()}
						>
							{m.timer_discard()}
						</Button>
						{#if timerDialog.mode === 'countdown' && timerDialog.pomodoroBreaksEnabled && timerDialog.status !== 'completed'}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={busy}
								onclick={() => void timerDialog.finishBlockAndStartBreak()}
							>
								<Coffee class="size-3.5" />
								{earlyBreakLabel}
							</Button>
						{/if}
					</div>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => (timerDialog.open = false)}
					>
						{m.pomodoro_minimize()}
					</Button>
				{/if}
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
