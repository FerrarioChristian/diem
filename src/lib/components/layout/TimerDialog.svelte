<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import Check from '@lucide/svelte/icons/check';
	import Clock from '@lucide/svelte/icons/clock';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Minus from '@lucide/svelte/icons/minus';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Square from '@lucide/svelte/icons/square';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
	import { createCompletionTracker, toEpochMs } from '#lib/domain/timer.js';
	import { createModalKeymap } from '#lib/shortcuts/dialog.js';
	import { formatClock, formatDuration, formatMinSec } from '#lib/utils/duration.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import {
		getRoutineTargetKey,
		getSessionTargetKey,
		timerDialog,
		type TimerDialogMode
	} from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	const COUNTDOWN_PRESETS = [15, 25, 45, 60];
	const RADIUS = 54;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	const sessionCompletionTracker = createCompletionTracker();
	const routineCompletionTracker = createCompletionTracker();
	const breakCompletionTracker = createCompletionTracker();

	let dialogContentEl = $state<HTMLElement | null>(null);

	let target = $derived(timerDialog.target);
	let isRoutine = $derived(target?.kind === 'ROUTINE');
	let routine = $derived(target?.kind === 'ROUTINE' ? target.routine : null);
	let pomo = $derived(timerDialog.activePomodoro);

	let titleText = $derived.by(() => {
		if (!target) return '';
		return target.kind === 'ROUTINE' ? target.routine.name : target.title;
	});

	let countdownPresets = $derived.by(() => {
		const extra =
			target?.kind === 'ROUTINE'
				? target.routine.estimatedMinutes
				: (target?.defaultMinutes ?? null);
		const list = [...COUNTDOWN_PRESETS];
		if (extra && extra > 0 && extra <= 240 && !list.includes(extra)) {
			list.push(extra);
		}
		return list.sort((a, b) => a - b).slice(0, 5);
	});

	let pomodoroPresets = $derived.by(() => {
		const presets: Array<{ work: number; brk: number }> = [
			{ work: 25, brk: 5 },
			{ work: 50, brk: 10 }
		];
		const customWork = timerAlerts.pomodoroWorkMinutes;
		const customBreak = timerAlerts.pomodoroBreakMinutes;
		if (!presets.some((p) => p.work === customWork && p.brk === customBreak)) {
			presets.unshift({ work: customWork, brk: customBreak });
		}
		return presets;
	});

	let dashOffset = $derived(CIRCUMFERENCE * (1 - timerDialog.progressPercent / 100));

	let displayClock = $derived.by(() => {
		if (timerDialog.isBreakActive) {
			return formatMinSec(timerDialog.breakRemainingSeconds);
		}
		if (timerDialog.mode === 'countdown' || timerDialog.mode === 'pomodoro') {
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

	let cycleLabel = $derived.by(() => {
		if (!pomo) return null;
		return pomo.totalCycles
			? m.pomodoro_cycle_badge({
					current: String(pomo.currentCycle),
					total: String(pomo.totalCycles)
				})
			: m.pomodoro_cycle_open({ current: String(pomo.currentCycle) });
	});

	let isFinalPomodoroCycle = $derived(
		Boolean(pomo && pomo.totalCycles !== null && pomo.currentCycle >= pomo.totalCycles)
	);

	let estimatedTaskMinutes = $derived(
		target?.kind === 'ROUTINE' ? target.routine.estimatedMinutes : (target?.defaultMinutes ?? null)
	);

	function stepMode(delta: -1 | 1) {
		const order: TimerDialogMode[] = ['stopwatch', 'countdown', 'pomodoro'];
		const idx = order.indexOf(timerDialog.mode);
		const next = order[(idx + delta + order.length) % order.length];
		void timerDialog.setMode(next);
	}

	function triggerPrimaryAction() {
		if (busy) return;
		if (!timerDialog.isActive) {
			void timerDialog.start();
			return;
		}
		if (timerDialog.isBreakActive) {
			void timerDialog.startNextPomodoroCycle();
			return;
		}
		if (timerDialog.status === 'completed' && pomo && !isFinalPomodoroCycle) {
			timerDialog.startPomodoroBreak();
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
			run: () => stepMode(-1)
		},
		{
			keys: ['ArrowRight', 'L'],
			when: () => !timerDialog.isBreakActive && !busy,
			run: () => stepMode(1)
		},
		{
			keys: 'Space',
			when: () => !busy,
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
				(timerDialog.isBreakActive || (timerDialog.isActive && timerDialog.mode !== 'stopwatch')),
			run: () => void timerDialog.extend(5)
		},
		{ keys: 'Enter', run: triggerPrimaryAction }
	]);

	// 1. Notify once when an Activity / Plan-Item countdown or Pomodoro cycle reaches zero
	$effect(() => {
		const sessions = timerDialog.activeCountdownSessions.filter(
			(s) =>
				s.segmentStartedAt !== null && timerDialog.getPomodoroForSession(s)?.breakEndAtMs == null
		);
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
			timerAlerts.playChime('work_done');
			const toastMsg = m.pomodoro_finished_toast({ name: s.activityName });
			timerAlerts.sendNotification(m.timer_dialog_title(), toastMsg, `timer-work-${s.id}`);
			toast.success(toastMsg);
			const meta = timerDialog.getPomodoroForSession(s);
			if (meta && (!meta.totalCycles || meta.currentCycle < meta.totalCycles)) {
				timerDialog.startPomodoroBreakForKey(getSessionTargetKey(s));
			}
			timerDialog.openForActiveSession(s);
		}
	});

	// 2. Notify once when a Routine countdown or Pomodoro cycle reaches zero
	$effect(() => {
		const countdowns = routineTimer.activeTimers.filter(
			(t) =>
				t.mode === 'countdown' &&
				t.segmentStartedAt !== null &&
				timerDialog.getPomodoroForRoutine(t.routineId)?.breakEndAtMs == null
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
			timerAlerts.playChime('work_done');
			const msg = m.routine_timer_countdown_finished({ name: t.routineName });
			timerAlerts.sendNotification(t.routineName, msg, `routine-${t.routineId}`);
			toast.success(msg);
			const meta = timerDialog.getPomodoroForRoutine(t.routineId);
			if (meta && (!meta.totalCycles || meta.currentCycle < meta.totalCycles)) {
				timerDialog.startPomodoroBreakForKey(getRoutineTargetKey(t.routineId));
			}
			timerDialog.openForActiveRoutine(t.routineId);
		}
	});

	// 3. Notify once when a Pomodoro break reaches zero
	$effect(() => {
		const breaks = timerDialog.activeBreaks;
		if (breaks.length === 0) {
			breakCompletionTracker.evaluate([]);
			return;
		}
		const now = liveClock.nowMs;
		const byKey: Record<string, (typeof breaks)[number]> = {};
		const items = breaks.map((meta) => {
			const snap = timerDialog.getBreakSnapshotForMeta(meta, now)!;
			const key = `break:${meta.targetKey}:${meta.breakEndAtMs}`;
			byKey[key] = meta;
			return {
				key,
				remainingSeconds: snap.remainingSeconds,
				overdueSeconds: Math.max(0, (now - meta.breakEndAtMs!) / 1000)
			};
		});
		for (const key of breakCompletionTracker.evaluate(items)) {
			const meta = byKey[key];
			if (!meta) continue;
			timerAlerts.playChime('break_done');
			const msg = m.pomodoro_break_finished_toast();
			timerAlerts.sendNotification(m.timer_dialog_title(), msg, `pomo-break-${meta.targetKey}`);
			toast.success(msg);
			timerDialog.openForTargetKey(meta.targetKey);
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
		class="sm:max-w-sm"
	>
		{#if target}
			<Dialog.Header>
				<div class="flex items-center justify-between gap-2 pr-7">
					<div class="flex min-w-0 items-center gap-2">
						<Dialog.Title class="truncate">{titleText}</Dialog.Title>
						{#if cycleLabel}
							<span class="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
								{cycleLabel}
							</span>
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
								<VolumeX class="size-3.5 text-muted-foreground/45" />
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
									<BellOff class="size-3.5 text-muted-foreground/45" />
								{/if}
							</Button>
						{/if}
					</div>
				</div>

				{#if routine?.description}
					<Dialog.Description class="truncate">{routine.description}</Dialog.Description>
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

			<div class="space-y-4 pt-1">
				{#if !timerDialog.isBreakActive}
					<Tabs.Root
						value={timerDialog.mode}
						onValueChange={(v) => {
							const next: TimerDialogMode = v === 'countdown' || v === 'pomodoro' ? v : 'stopwatch';
							void timerDialog.setMode(next);
						}}
					>
						<Tabs.List class="grid w-full grid-cols-3">
							<Tabs.Trigger value="stopwatch" disabled={busy}>
								{m.routine_timer_mode_stopwatch()}
							</Tabs.Trigger>
							<Tabs.Trigger value="countdown" disabled={busy}>
								{m.timer_mode_countdown_tab()}
							</Tabs.Trigger>
							<Tabs.Trigger value="pomodoro" disabled={busy}>
								{m.activities_pomodoro()}
							</Tabs.Trigger>
						</Tabs.List>
					</Tabs.Root>

					<!-- Countdown idle duration selector -->
					{#if timerDialog.mode === 'countdown' && !timerDialog.isActive}
						<div class="flex flex-wrap items-center justify-center gap-1.5">
							{#each countdownPresets as mins (mins)}
								<Button
									type="button"
									size="xs"
									variant={timerDialog.draftCountdownMinutes === mins ? 'default' : 'outline'}
									onclick={() => timerDialog.setCountdownMinutes(mins)}
								>
									{mins}m
								</Button>
							{/each}
							<Input
								type="number"
								min={1}
								max={240}
								value={timerDialog.draftCountdownMinutes}
								onchange={(e) =>
									timerDialog.setCountdownMinutes(
										Number((e.currentTarget as HTMLInputElement).value)
									)}
								aria-label={m.picker_duration_label()}
								class="h-7 w-16 text-center text-xs tabular-nums"
							/>
						</div>
					{/if}

					<!-- Pomodoro idle rhythm & cycles selector -->
					{#if timerDialog.mode === 'pomodoro' && !timerDialog.isActive}
						<div class="space-y-2.5">
							<div class="flex flex-wrap items-center justify-center gap-1.5">
								{#each pomodoroPresets as preset (`${preset.work}-${preset.brk}`)}
									{@const selected =
										timerDialog.draftPomodoroWorkMinutes === preset.work &&
										timerDialog.draftPomodoroBreakMinutes === preset.brk}
									<Button
										type="button"
										size="xs"
										variant={selected ? 'default' : 'outline'}
										onclick={() => timerDialog.setPomodoroPreset(preset.work, preset.brk)}
									>
										{preset.work}/{preset.brk}m
									</Button>
								{/each}
							</div>

							<div class="grid grid-cols-2 gap-2">
								<div class="space-y-1">
									<Label for="pomo-draft-work" class="text-xs text-muted-foreground">
										{m.timer_pomodoro_focus_min()}
									</Label>
									<Input
										id="pomo-draft-work"
										type="number"
										min={5}
										max={120}
										value={timerDialog.draftPomodoroWorkMinutes}
										onchange={(e) =>
											timerDialog.setPomodoroPreset(
												Number((e.currentTarget as HTMLInputElement).value),
												timerDialog.draftPomodoroBreakMinutes
											)}
										class="h-8 text-xs tabular-nums"
									/>
								</div>
								<div class="space-y-1">
									<Label for="pomo-draft-break" class="text-xs text-muted-foreground">
										{m.timer_pomodoro_break_min()}
									</Label>
									<Input
										id="pomo-draft-break"
										type="number"
										min={1}
										max={30}
										value={timerDialog.draftPomodoroBreakMinutes}
										onchange={(e) =>
											timerDialog.setPomodoroPreset(
												timerDialog.draftPomodoroWorkMinutes,
												Number((e.currentTarget as HTMLInputElement).value)
											)}
										class="h-8 text-xs tabular-nums"
									/>
								</div>
							</div>

							{#if timerDialog.draftPomodoroCycles !== null}
								<div
									class="flex items-center justify-between rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs"
								>
									<span class="text-muted-foreground">
										{#if estimatedTaskMinutes}
											{m.timer_pomodoro_cycles_for_estimate({
												duration: formatDuration(estimatedTaskMinutes * 60)
											})}
										{:else}
											{m.timer_pomodoro_cycles_label()}
										{/if}
									</span>
									<div class="flex items-center gap-1 tabular-nums">
										<Button
											type="button"
											variant="ghost"
											size="icon-xs"
											onclick={() => timerDialog.adjustPomodoroCycles(-1)}
											aria-label="-1"
										>
											<Minus class="size-3" />
										</Button>
										<span class="min-w-12 text-center font-medium">
											{timerDialog.draftPomodoroCycles === 1
												? m.timer_pomodoro_cycles_one()
												: m.timer_pomodoro_cycles_count({
														count: String(timerDialog.draftPomodoroCycles)
													})}
										</span>
										<Button
											type="button"
											variant="ghost"
											size="icon-xs"
											onclick={() => timerDialog.adjustPomodoroCycles(1)}
											aria-label="+1"
										>
											<Plus class="size-3" />
										</Button>
									</div>
								</div>
							{/if}
						</div>
					{/if}
				{/if}

				<!-- Progress Ring -->
				<div class="flex flex-col items-center gap-2 py-1">
					<div class="relative flex size-36 items-center justify-center">
						<svg class="size-full -rotate-90" viewBox="0 0 128 128">
							<circle
								cx="64"
								cy="64"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="5"
								class="text-muted"
							/>
							<circle
								cx="64"
								cy="64"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="5"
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
							{#if timerDialog.isBreakActive}
								<span
									class="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
								>
									<Coffee class="size-3" />
									{timerDialog.breakStatus === 'completed'
										? m.pomodoro_break_done_label()
										: m.timer_break_label()}
								</span>
							{:else if timerDialog.status === 'paused'}
								<span class="text-xs text-muted-foreground">
									{m.active_sessions_paused()}
								</span>
							{:else if timerDialog.status === 'completed'}
								<span class="text-xs font-medium text-amber-600 dark:text-amber-400">
									{m.active_sessions_times_up()}
								</span>
							{:else if timerDialog.isActive && timerDialog.mode !== 'stopwatch' && timerDialog.elapsedSeconds > 0}
								<span class="text-xs text-muted-foreground tabular-nums">
									{formatClock(timerDialog.elapsedSeconds)}
								</span>
							{/if}
						</div>
					</div>

					<!-- Discreet +5m / +2m chip directly under the ring -->
					{#if timerDialog.isBreakActive}
						<Button
							type="button"
							variant="ghost"
							size="xs"
							class="text-muted-foreground"
							onclick={() => timerDialog.extendBreak(2)}
						>
							<Plus class="size-3" />
							2m
						</Button>
					{:else if timerDialog.isActive && timerDialog.mode !== 'stopwatch'}
						<Button
							type="button"
							variant="ghost"
							size="xs"
							class="text-muted-foreground"
							disabled={busy}
							onclick={() => void timerDialog.extend(5)}
						>
							<Plus class="size-3" />
							5m
						</Button>
					{/if}
				</div>

				<!-- Primary Controls (single uncluttered row) -->
				{#if !timerDialog.isActive}
					<Button
						type="button"
						class="w-full"
						disabled={busy}
						onclick={() => void timerDialog.start()}
					>
						<Play class="size-4 fill-current" />
						{m.activities_start()}
						<Kbd.Root
							class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
						>
							↵
						</Kbd.Root>
					</Button>
				{:else if timerDialog.isBreakActive}
					<div class="flex items-center gap-2">
						<Button
							type="button"
							class="flex-1"
							disabled={busy}
							onclick={() => void timerDialog.startNextPomodoroCycle()}
						>
							<Play class="size-3.5 fill-current" />
							{m.timer_next_cycle_btn({ next: String((pomo?.currentCycle ?? 1) + 1) })}
						</Button>
						{#if isRoutine}
							<Button
								type="button"
								variant="outline"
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
								disabled={busy}
								onclick={() => void timerDialog.stopOrComplete()}
							>
								<Square class="size-3 fill-current" />
								{m.activities_stop()}
							</Button>
						{/if}
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							disabled={busy}
							class="text-muted-foreground hover:text-destructive"
							onclick={() => void timerDialog.discard()}
							aria-label={m.timer_discard()}
							title={m.timer_discard()}
						>
							<Trash2 class="size-4" />
						</Button>
					</div>
				{:else}
					<div class="flex items-center gap-2">
						{#if pomo}
							<Button
								type="button"
								variant={timerDialog.status === 'completed' && !isFinalPomodoroCycle
									? 'default'
									: 'outline'}
								disabled={busy}
								onclick={() => timerDialog.startPomodoroBreak()}
								title={m.timer_break_tooltip({ minutes: String(pomo.breakMinutes) })}
							>
								<Coffee class="size-3.5" />
								{m.pomodoro_pause()}
							</Button>
						{:else}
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
						{/if}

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
							<Button
								type="button"
								size="icon-sm"
								variant="ghost"
								disabled={busy}
								class="text-muted-foreground"
								onclick={() => void timerDialog.resetRoutine()}
								aria-label={m.pomodoro_reset()}
								title={m.pomodoro_reset()}
							>
								<RotateCcw class="size-3.5" />
							</Button>
						{:else}
							<Button
								type="button"
								variant="destructive"
								class="flex-1"
								disabled={busy}
								onclick={() => void timerDialog.stopOrComplete()}
							>
								<Square class="size-3 fill-current" />
								{m.activities_stop()}
							</Button>
						{/if}

						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							disabled={busy}
							class="text-muted-foreground hover:text-destructive"
							onclick={() => void timerDialog.discard()}
							aria-label={m.timer_discard()}
							title={m.timer_discard()}
						>
							<Trash2 class="size-4" />
						</Button>
					</div>
				{/if}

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
				{#if routine && routine.checklistItems.length > 0}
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
		{/if}
	</Dialog.Content>
</Dialog.Root>
