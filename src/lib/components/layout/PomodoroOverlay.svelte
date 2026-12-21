<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import Pause from '@lucide/svelte/icons/pause';
	import Square from '@lucide/svelte/icons/square';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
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

	let dialogContentEl = $state<HTMLElement | null>(null);
	let dashOffset = $derived(CIRCUMFERENCE * (1 - pomodoro.progressPercent / 100));
	let alreadyTracking = $derived(
		pomodoro.planItemId
			? timerFlow.activeSessions.some((s) => s.planItemId === pomodoro.planItemId)
			: pomodoro.activityId
				? timerFlow.activeSessions.some((s) => s.activityId === pomodoro.activityId)
				: false
	);

	function stepPreset(delta: -1 | 1) {
		const idx = PRESETS.indexOf(pomodoro.durationMinutes);
		const nextIdx = idx < 0 ? 0 : (idx + delta + PRESETS.length) % PRESETS.length;
		pomodoro.setDuration(PRESETS[nextIdx]);
	}

	function triggerPrimaryAction() {
		if (pomodoro.status === 'idle') {
			void pomodoro.start();
		} else {
			pomodoro.stopAndWrapUp();
		}
	}

	const handleDialogKeydown = createModalKeymap([
		{ keys: 'Mod+Enter', run: triggerPrimaryAction },
		{
			keys: ['ArrowLeft', 'H'],
			when: () => pomodoro.status === 'idle',
			run: () => stepPreset(-1)
		},
		{
			keys: ['ArrowRight', 'L'],
			when: () => pomodoro.status === 'idle',
			run: () => stepPreset(1)
		},
		{
			keys: 'Space',
			when: () => pomodoro.status === 'running' || pomodoro.status === 'paused',
			run: () => pomodoro.togglePause()
		},
		{
			keys: ['+', '='],
			when: () => pomodoro.status !== 'idle',
			run: () => pomodoro.extendMinutes(5)
		},
		{ keys: 'Enter', run: triggerPrimaryAction }
	]);

	// Notify once when a running Pomodoro block reaches zero (even after background-tab throttling)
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
			toast.success(m.pomodoro_finished_toast({ name: s.activityName }));
			pomodoro.openForSession(s);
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
			<div class="flex items-center gap-2">
				<Dialog.Title>{m.pomodoro_title()}</Dialog.Title>
				{#if pomodoro.status === 'running'}
					<Badge variant="secondary" class="text-xs text-amber-600 dark:text-amber-400">
						{m.pomodoro_status_active()}
					</Badge>
				{:else if pomodoro.status === 'paused'}
					<Badge variant="secondary" class="text-xs text-muted-foreground">
						{m.active_sessions_paused()}
					</Badge>
				{/if}
			</div>
			<Dialog.Description class="truncate font-medium text-foreground">
				{pomodoro.activityName}
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col items-center gap-5 py-4">
			{#if pomodoro.status === 'idle'}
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
						class="text-amber-500 transition-[stroke-dashoffset] duration-500"
					/>
				</svg>
				<div class="absolute flex flex-col items-center">
					<span class="text-3xl font-semibold tracking-tight tabular-nums">
						{formatMinSec(pomodoro.remainingSeconds)}
					</span>
					{#if pomodoro.status === 'completed'}
						<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
							{m.active_sessions_block_complete()}
						</span>
					{/if}
				</div>
			</div>

			{#if pomodoro.status === 'idle'}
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
			{#if pomodoro.status === 'idle'}
				<Button variant="ghost" size="sm" onclick={() => pomodoro.clearCountdown()}>
					{m.common_cancel()}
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
