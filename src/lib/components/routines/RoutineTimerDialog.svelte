<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import Pause from '@lucide/svelte/icons/pause';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Check from '@lucide/svelte/icons/check';
	import Link2 from '@lucide/svelte/icons/link-2';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
	import { createModalKeymap } from '#lib/shortcuts/dialog.js';
	import { createCompletionTracker } from '#lib/domain/timer.js';
	import { formatClock, formatMinSec } from '#lib/utils/duration.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	const RADIUS = 52;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
	const completionTracker = createCompletionTracker();

	let routine = $derived(routineTimer.dialogRoutine);
	let active = $derived(routineTimer.selectedActiveTimer);
	let activeStatus = $derived(active ? routineTimer.getStatus(active) : null);
	let mode = $derived(active ? active.mode : routineTimer.draftMode);
	let checkedIdSet = $derived(
		new Set(active ? active.checkedItemIds : routineTimer.draftCheckedIds)
	);
	let targetSeconds = $derived(
		active ? active.targetSeconds : Math.max(1, routine?.estimatedMinutes ?? 5) * 60
	);
	let elapsedSeconds = $derived(active ? routineTimer.getElapsedSeconds(active) : 0);
	let displaySeconds = $derived(
		mode === 'countdown' ? Math.max(0, targetSeconds - elapsedSeconds) : elapsedSeconds
	);
	let progressRatio = $derived(
		mode === 'countdown'
			? Math.min(1, elapsedSeconds / Math.max(1, targetSeconds))
			: (elapsedSeconds % 60) / 60
	);
	let dashOffset = $derived(CIRCUMFERENCE * (1 - progressRatio));
	let targetMinutesLabel = $derived(Math.max(1, Math.round(targetSeconds / 60)));
	let busy = $derived(routine !== null && routineTimer.busyRoutineId === routine.id);
	let formattedClock = $derived(
		displaySeconds >= 3600 ? formatClock(displaySeconds) : formatMinSec(displaySeconds)
	);
	let dialogContentEl = $state<HTMLElement | null>(null);

	function togglePlayback() {
		if (busy) return;
		if (!active) {
			void routineTimer.startSelected();
		} else if (activeStatus === 'running') {
			void routineTimer.pause(active.routineId);
		} else {
			void routineTimer.resume(active.routineId);
		}
	}

	const handleDialogKeydown = createModalKeymap(
		[
			{
				keys: 'Mod+Enter',
				when: () => !busy,
				run: () => routine && routineTimer.complete(routine.id)
			},
			{
				keys: ['ArrowLeft', 'H'],
				when: () => !busy,
				run: () => routineTimer.setMode('stopwatch')
			},
			{
				keys: ['ArrowRight', 'L'],
				when: () => !busy,
				run: () => routineTimer.setMode('countdown')
			},
			{
				keys: ['+', '='],
				when: () => Boolean(active && mode === 'countdown' && !busy),
				run: () => active && routineTimer.extendCountdown(active.routineId, 5)
			},
			{ keys: 'Space', when: () => !busy, run: togglePlayback },
			{
				keys: 'Enter',
				when: () => Boolean(active && !busy),
				run: () => routine && routineTimer.complete(routine.id)
			}
		],
		{ when: () => Boolean(routine) }
	);

	// Notify once when a running routine countdown hits zero (even after background-tab throttling)
	$effect(() => {
		const countdowns = routineTimer.activeTimers.filter(
			(t) => t.mode === 'countdown' && t.segmentStartedAt !== null
		);
		if (countdowns.length === 0) {
			completionTracker.evaluate([]);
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
		for (const key of completionTracker.evaluate(items)) {
			const t = byKey[key];
			if (!t) continue;
			timerAlerts.playChime('work_done');
			const msg = m.routine_timer_countdown_finished({ name: t.routineName });
			timerAlerts.sendNotification(t.routineName, msg, `routine-${t.routineId}`);
			toast.success(msg);
			routineTimer.openActiveById(t.routineId);
		}
	});
</script>

<Dialog.Root bind:open={routineTimer.open}>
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
		{#if routine}
			<Dialog.Header>
				<div class="flex flex-wrap items-center gap-2">
					<Badge variant="secondary">{routine.sessionGroup}</Badge>
					<span class="text-xs text-muted-foreground tabular-nums">
						~{routine.estimatedMinutes}m
					</span>
					{#if activeStatus === 'running'}
						<Badge
							variant="outline"
							class="gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300"
						>
							<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
							{m.routine_timer_status_tracking()}
						</Badge>
					{:else if activeStatus === 'paused'}
						<Badge variant="outline" class="text-xs text-muted-foreground">
							{m.routine_timer_status_paused()}
						</Badge>
					{:else if activeStatus === 'completed'}
						<Badge
							variant="outline"
							class="border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300"
						>
							{m.routine_timer_status_countdown_done()}
						</Badge>
					{/if}
				</div>
				<Dialog.Title class="pt-1">{routine.name}</Dialog.Title>
				{#if routine.description}
					<Dialog.Description>{routine.description}</Dialog.Description>
				{:else if routine.activityName}
					<Dialog.Description class="inline-flex items-center gap-1.5 text-xs">
						<Link2 class="size-3" />
						{m.routine_timer_logs_to_activity({ activity: routine.activityName })}
					</Dialog.Description>
				{/if}
			</Dialog.Header>

			<div class="space-y-4 py-2">
				<Tabs.Root
					value={mode}
					onValueChange={(v) => {
						routineTimer.setMode(v === 'countdown' ? 'countdown' : 'stopwatch');
					}}
				>
					<Tabs.List class="grid w-full grid-cols-2">
						<Tabs.Trigger value="stopwatch">{m.routine_timer_mode_stopwatch()}</Tabs.Trigger>
						<Tabs.Trigger value="countdown">
							{m.routine_timer_mode_countdown({ minutes: String(targetMinutesLabel) })}
						</Tabs.Trigger>
					</Tabs.List>
				</Tabs.Root>

				<div class="flex flex-col items-center gap-4">
					<div class="relative flex size-36 items-center justify-center">
						<svg class="size-full -rotate-90" viewBox="0 0 120 120">
							<circle
								cx="60"
								cy="60"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="6"
								class="text-muted"
							/>
							<circle
								cx="60"
								cy="60"
								r={RADIUS}
								fill="none"
								stroke="currentColor"
								stroke-width="6"
								stroke-linecap="round"
								stroke-dasharray={CIRCUMFERENCE}
								stroke-dashoffset={dashOffset}
								class="{mode === 'countdown'
									? 'text-amber-500'
									: 'text-emerald-500'} transition-[stroke-dashoffset] duration-300"
							/>
						</svg>
						<div class="absolute flex flex-col items-center">
							<span class="text-2xl font-semibold tracking-tight tabular-nums">
								{formattedClock}
							</span>
							{#if activeStatus === 'completed'}
								<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
									{m.active_sessions_times_up()}
								</span>
							{:else if mode === 'countdown' && elapsedSeconds > 0}
								<span class="text-xs text-muted-foreground tabular-nums">
									{m.routine_timer_elapsed({ time: formatMinSec(elapsedSeconds) })}
								</span>
							{/if}
						</div>
					</div>

					<div class="flex flex-wrap items-center justify-center gap-2">
						{#if !active}
							<Button size="sm" disabled={busy} onclick={() => routineTimer.startSelected()}>
								<Play class="size-3.5 fill-current" />
								{m.activities_start()}
								<Kbd.Root
									class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
								>
									Space
								</Kbd.Root>
							</Button>
						{:else if activeStatus === 'running'}
							<Button
								size="sm"
								variant="outline"
								disabled={busy}
								onclick={() => routineTimer.pause(active.routineId)}
							>
								<Pause class="size-3.5" />
								{m.pomodoro_pause()}
								<Kbd.Root class="ml-0.5 hidden sm:inline-flex">Space</Kbd.Root>
							</Button>
						{:else}
							<Button
								size="sm"
								disabled={busy}
								onclick={() => routineTimer.resume(active.routineId)}
							>
								<Play class="size-3.5 fill-current" />
								{elapsedSeconds > 0 ? m.pomodoro_resume() : m.activities_start()}
								<Kbd.Root
									class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
								>
									Space
								</Kbd.Root>
							</Button>
						{/if}

						{#if active && mode === 'countdown'}
							<Button
								size="sm"
								variant="outline"
								disabled={busy}
								onclick={() => routineTimer.extendCountdown(active.routineId, 5)}
							>
								<Plus class="size-3.5" />
								+5m
							</Button>
						{/if}

						{#if active}
							<Button
								size="icon-sm"
								variant="outline"
								disabled={busy}
								onclick={() => routineTimer.reset(active.routineId)}
								aria-label={m.pomodoro_reset()}
								title={m.pomodoro_reset()}
							>
								<RotateCcw class="size-3.5" />
							</Button>
						{/if}
					</div>
				</div>

				{#if routine.checklistItems.length > 0}
					<div class="space-y-2 rounded-xl border p-3">
						<p class="text-xs font-medium text-muted-foreground">{m.routines_checklist()}</p>
						<div class="space-y-2">
							{#each routine.checklistItems as item (item.id)}
								{@const isChecked = checkedIdSet.has(item.id)}
								<label class="flex items-center gap-2.5 text-sm">
									<Checkbox
										checked={isChecked}
										onCheckedChange={(val) => {
											routineTimer.toggleStep(item.id, Boolean(val));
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
				<div class="flex items-center gap-1.5">
					{#if active}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={busy}
							class="text-muted-foreground hover:text-destructive"
							onclick={() => routineTimer.discard(active.routineId)}
						>
							{m.routine_timer_discard()}
						</Button>
					{:else}
						<Button type="button" variant="ghost" size="sm" onclick={() => routineTimer.minimize()}>
							{m.common_cancel()}
						</Button>
					{/if}
				</div>

				<div class="flex items-center gap-2">
					{#if active}
						<Button
							type="button"
							variant="outline"
							size="sm"
							onclick={() => routineTimer.minimize()}
						>
							{m.pomodoro_minimize()}
						</Button>
					{/if}
					<Button
						type="button"
						size="sm"
						disabled={busy}
						class="bg-emerald-600 text-white hover:bg-emerald-700"
						onclick={() => routineTimer.complete(routine.id)}
					>
						<Check class="size-4" />
						{m.routines_quick_complete()}
						{#if active}
							<Kbd.Root class="ml-0.5 hidden bg-white/20 text-white sm:inline-flex">↵</Kbd.Root>
						{/if}
					</Button>
				</div>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
