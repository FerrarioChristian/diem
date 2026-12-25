<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Play from '@lucide/svelte/icons/play';
	import Pause from '@lucide/svelte/icons/pause';
	import Square from '@lucide/svelte/icons/square';
	import Plus from '@lucide/svelte/icons/plus';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
	import { createModalKeymap } from '#lib/shortcuts/dialog.js';
	import { createCompletionTracker, toEpochMs } from '#lib/domain/timer.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { pomodoro } from '#lib/stores/pomodoro.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import { formatMinSec } from '#lib/utils/duration.js';
	import * as m from '#lib/paraglide/messages.js';

	const PRESETS = [15, 25, 45, 50];
	const RADIUS = 54;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
	const completionTracker = createCompletionTracker();
	const breakCompletionTracker = createCompletionTracker();

	let dialogContentEl = $state<HTMLElement | null>(null);
	let activeProgress = $derived(
		pomodoro.isBreakActive ? pomodoro.breakProgressPercent : pomodoro.progressPercent
	);
	let dashOffset = $derived(CIRCUMFERENCE * (1 - activeProgress / 100));
	let alreadyTracking = $derived(
		pomodoro.planItemId
			? timerFlow.activeSessions.some((s) => s.planItemId === pomodoro.planItemId)
			: pomodoro.activityId
				? timerFlow.activeSessions.some((s) => s.activityId === pomodoro.activityId)
				: false
	);

	let cycleBadgeLabel = $derived.by(() => {
		const total = pomodoro.cyclesBeforeLongBreak;
		const completed = pomodoro.completedCyclesToday;
		const current =
			pomodoro.status === 'running' || pomodoro.status === 'paused'
				? (completed % total) + 1
				: completed === 0
					? 0
					: ((completed - 1) % total) + 1;
		return current > 0
			? m.pomodoro_cycle_badge({ current: String(current), total: String(total) })
			: null;
	});

	function stepPreset(delta: -1 | 1) {
		const idx = PRESETS.indexOf(pomodoro.durationMinutes);
		const nextIdx = idx < 0 ? 0 : (idx + delta + PRESETS.length) % PRESETS.length;
		pomodoro.setDuration(PRESETS[nextIdx]);
	}

	function triggerPrimaryAction() {
		if (pomodoro.isBreakActive) {
			void pomodoro.resumeAfterBreak();
			return;
		}
		if (pomodoro.status === 'idle') {
			void pomodoro.start();
		} else if (pomodoro.status === 'completed') {
			void pomodoro.saveAndStartBreak();
		} else {
			pomodoro.stopAndWrapUp();
		}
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
			when: () => !pomodoro.isBreakActive && pomodoro.status === 'idle',
			run: () => stepPreset(-1)
		},
		{
			keys: ['ArrowRight', 'L'],
			when: () => !pomodoro.isBreakActive && pomodoro.status === 'idle',
			run: () => stepPreset(1)
		},
		{
			keys: 'Space',
			when: () =>
				!pomodoro.isBreakActive && (pomodoro.status === 'running' || pomodoro.status === 'paused'),
			run: () => pomodoro.togglePause()
		},
		{
			keys: ['+', '='],
			when: () => pomodoro.isBreakActive || pomodoro.status !== 'idle',
			run: () => {
				if (pomodoro.isBreakActive) {
					pomodoro.extendBreak(2);
				} else {
					void pomodoro.extendMinutes(5);
				}
			}
		},
		{ keys: 'Enter', run: triggerPrimaryAction }
	]);

	// Notify once when a running Pomodoro work block reaches zero (even after background-tab throttling)
	$effect(() => {
		const sessions = pomodoro.activeSessions.filter((s) => s.segmentStartedAt !== null);
		if (sessions.length === 0) {
			completionTracker.evaluate([]);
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
					remainingSeconds: pomodoro.getRemainingForSession(s, now),
					overdueSeconds: Math.max(0, (now - endMs) / 1000)
				}
			];
		});
		for (const key of completionTracker.evaluate(items)) {
			const s = byKey[key];
			if (!s) continue;
			pomodoro.recordCompletedCycle();
			timerAlerts.playChime('work_done');
			const toastMsg = m.pomodoro_finished_toast({ name: s.activityName });
			timerAlerts.sendNotification(m.pomodoro_title(), toastMsg, `pomo-work-${s.id}`);
			toast.success(toastMsg);
			pomodoro.openForSession(s);
		}
	});

	// Notify once when a client-side Pomodoro break reaches zero
	$effect(() => {
		const br = pomodoro.breakState;
		if (!br) {
			breakCompletionTracker.evaluate([]);
			return;
		}
		const now = liveClock.nowMs;
		const key = `break:${br.endAtMs}:${br.totalSeconds}`;
		const triggered = breakCompletionTracker.evaluate([
			{
				key,
				remainingSeconds: pomodoro.breakRemainingSeconds,
				overdueSeconds: Math.max(0, (now - br.endAtMs) / 1000)
			}
		]);
		if (triggered.length > 0) {
			timerAlerts.playChime('break_done');
			const msg = m.pomodoro_break_finished_toast();
			timerAlerts.sendNotification(m.pomodoro_title(), msg, 'pomo-break');
			toast.success(msg);
			pomodoro.open = true;
		}
	});
</script>

<Dialog.Root bind:open={pomodoro.open}>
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
		<Dialog.Header>
			<div class="flex items-center justify-between gap-2 pr-6">
				<div class="flex flex-wrap items-center gap-1.5">
					<Dialog.Title>
						{#if pomodoro.isBreakActive}
							{pomodoro.breakState?.kind === 'long'
								? m.pomodoro_break_long_label()
								: m.pomodoro_break_short_label()}
						{:else}
							{m.pomodoro_title()}
						{/if}
					</Dialog.Title>
					{#if pomodoro.isBreakActive}
						<Badge variant="secondary" class="text-xs text-emerald-600 dark:text-emerald-400">
							<Coffee class="mr-1 size-3" />
							{pomodoro.breakStatus === 'completed'
								? m.common_done()
								: m.pomodoro_break_active_badge()}
						</Badge>
					{:else if pomodoro.status === 'running'}
						<Badge variant="secondary" class="text-xs text-amber-600 dark:text-amber-400">
							{m.pomodoro_status_active()}
						</Badge>
					{:else if pomodoro.status === 'paused'}
						<Badge variant="secondary" class="text-xs text-muted-foreground">
							{m.active_sessions_paused()}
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
			<Dialog.Description class="truncate font-medium text-foreground">
				{#if pomodoro.isBreakActive}
					{#if pomodoro.breakState?.resumeTarget}
						{m.pomodoro_break_next_up({ name: pomodoro.breakState.resumeTarget.activityName })}
					{:else}
						{m.pomodoro_break_recharge_hint()}
					{/if}
				{:else}
					{pomodoro.activityName}
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col items-center gap-5 py-4">
			{#if !pomodoro.isBreakActive && pomodoro.status === 'idle'}
				<div class="flex items-center gap-1.5">
					{#each PRESETS as mins (mins)}
						<Button
							size="sm"
							variant={pomodoro.durationMinutes === mins ? 'default' : 'outline'}
							onclick={() => pomodoro.setDuration(mins)}
						>
							{mins}m
						</Button>
					{/each}
				</div>
			{/if}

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
						class="{pomodoro.isBreakActive
							? 'text-emerald-500'
							: 'text-amber-500'} transition-[stroke-dashoffset] duration-500"
					/>
				</svg>
				<div class="absolute flex flex-col items-center">
					<span class="text-3xl font-semibold tracking-tight tabular-nums">
						{formatMinSec(
							pomodoro.isBreakActive ? pomodoro.breakRemainingSeconds : pomodoro.remainingSeconds
						)}
					</span>
					{#if pomodoro.isBreakActive && pomodoro.breakStatus === 'completed'}
						<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
							{m.pomodoro_break_done_label()}
						</span>
					{:else if !pomodoro.isBreakActive && pomodoro.status === 'completed'}
						<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
							{m.active_sessions_block_complete()}
						</span>
					{/if}
				</div>
			</div>

			{#if pomodoro.isBreakActive}
				<div class="flex w-full items-center gap-2">
					<Button variant="outline" onclick={() => pomodoro.extendBreak(2)}>
						<Plus class="size-4" />
						+2m
					</Button>
					<Button
						class="flex-1"
						disabled={timerFlow.busy || pomodoro.busy}
						onclick={() => void pomodoro.resumeAfterBreak()}
					>
						<Play class="size-4" />
						{pomodoro.breakState?.resumeTarget
							? m.pomodoro_break_resume_work()
							: m.pomodoro_break_end_btn()}
					</Button>
				</div>
			{:else if pomodoro.status === 'idle'}
				<Button
					class="w-full"
					disabled={timerFlow.busy || pomodoro.busy}
					onclick={() => pomodoro.start()}
				>
					<Play class="size-4" />
					{alreadyTracking
						? m.pomodoro_attach()
						: m.pomodoro_start_session({ minutes: String(pomodoro.durationMinutes) })}
					<Kbd.Root
						class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
					>
						↵
					</Kbd.Root>
				</Button>
			{:else if pomodoro.status === 'completed'}
				<div class="flex w-full flex-col gap-2">
					<Button
						class="w-full"
						disabled={timerFlow.busy || pomodoro.busy}
						onclick={() => void pomodoro.saveAndStartBreak()}
					>
						<Coffee class="size-4" />
						{pomodoro.nextBreakKind === 'long'
							? m.pomodoro_save_long_break({ minutes: String(pomodoro.nextBreakMinutes) })
							: m.pomodoro_save_short_break({ minutes: String(pomodoro.nextBreakMinutes) })}
					</Button>
					<div class="flex w-full items-center gap-2">
						<Button
							variant="outline"
							class="flex-1"
							disabled={pomodoro.busy}
							onclick={() => pomodoro.extendMinutes(5)}
						>
							<Plus class="size-4" />
							+5m
						</Button>
						<Button
							variant="destructive"
							class="flex-1"
							disabled={timerFlow.busy || pomodoro.busy}
							onclick={() => pomodoro.stopAndWrapUp()}
						>
							<Square class="size-3.5 fill-current" />
							{m.pomodoro_stop_save()}
						</Button>
					</div>
				</div>
			{:else}
				<div class="flex w-full items-center gap-2">
					{#if pomodoro.status === 'running' || pomodoro.status === 'paused'}
						<Button
							variant="outline"
							disabled={timerFlow.busy || pomodoro.busy}
							onclick={() => pomodoro.togglePause()}
						>
							{#if pomodoro.status === 'paused'}
								<Play class="size-4 fill-current" />
								{m.pomodoro_resume()}
							{:else}
								<Pause class="size-4" />
								{m.pomodoro_pause()}
							{/if}
						</Button>
					{/if}
					<Button
						variant="outline"
						class="flex-1"
						disabled={pomodoro.busy}
						onclick={() => pomodoro.extendMinutes(5)}
					>
						<Plus class="size-4" />
						+5m
					</Button>
					<Button
						variant="destructive"
						class="flex-1"
						disabled={timerFlow.busy || pomodoro.busy}
						onclick={() => pomodoro.stopAndWrapUp()}
					>
						<Square class="size-3.5 fill-current" />
						{m.pomodoro_stop_save()}
					</Button>
				</div>
			{/if}
		</div>

		<Dialog.Footer class="flex-wrap gap-2 sm:justify-between">
			{#if pomodoro.isBreakActive}
				<Button
					variant="ghost"
					size="sm"
					class="text-muted-foreground"
					onclick={() => pomodoro.skipBreak()}
				>
					<SkipForward class="size-3.5" />
					{m.pomodoro_break_skip()}
				</Button>
				<Button variant="outline" size="sm" onclick={() => (pomodoro.open = false)}>
					{m.pomodoro_minimize()}
				</Button>
			{:else if pomodoro.status === 'idle'}
				<Button variant="ghost" size="sm" onclick={() => pomodoro.clearCountdown()}>
					{m.common_cancel()}
				</Button>
				<Button
					variant="ghost"
					size="sm"
					class="text-muted-foreground"
					onclick={() => pomodoro.startBreak()}
				>
					<Coffee class="size-3.5" />
					{pomodoro.nextBreakKind === 'long'
						? m.pomodoro_start_long_break({ minutes: String(pomodoro.nextBreakMinutes) })
						: m.pomodoro_start_short_break({ minutes: String(pomodoro.nextBreakMinutes) })}
				</Button>
			{:else}
				<Button
					variant="ghost"
					size="sm"
					class="text-muted-foreground"
					onclick={() => pomodoro.clearCountdown()}
				>
					{m.pomodoro_clear()}
				</Button>
				<Button variant="outline" size="sm" onclick={() => (pomodoro.open = false)}>
					{m.pomodoro_minimize()}
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
