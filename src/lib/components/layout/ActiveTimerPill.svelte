<script lang="ts">
	import Coffee from '@lucide/svelte/icons/coffee';
	import Play from '@lucide/svelte/icons/play';
	import Pause from '@lucide/svelte/icons/pause';
	import Square from '@lucide/svelte/icons/square';
	import Check from '@lucide/svelte/icons/check';
	import Timer from '@lucide/svelte/icons/timer';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { formatClock, formatMinSec } from '#lib/utils/duration.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { ActiveSessionView } from '#lib/server/services/session.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		activeSessions: ActiveSessionView[];
	}

	let { activeSessions }: Props = $props();

	let totalActiveCount = $derived(activeSessions.length + routineTimer.activeTimers.length);
</script>

<div class="flex items-center gap-2">
	{#if timerDialog.isBreakActive}
		<div
			class="flex h-8 items-center gap-1.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 pr-1 pl-2.5 text-xs text-emerald-700 dark:text-emerald-300"
		>
			<button
				type="button"
				onclick={() => timerDialog.openBreak()}
				class="inline-flex items-center gap-1.5 font-medium hover:underline"
			>
				<Coffee class="size-3.5 shrink-0" />
				<span>
					{timerDialog.breakState?.kind === 'long'
						? m.pomodoro_break_long_label()
						: m.pomodoro_break_short_label()}
				</span>
				<span class="tabular-nums">
					{timerDialog.breakStatus === 'completed'
						? m.common_done()
						: formatMinSec(timerDialog.breakRemainingSeconds)}
				</span>
			</button>
			<Button
				variant="ghost"
				size="icon-xs"
				onclick={() => timerDialog.skipBreak()}
				aria-label={m.pomodoro_break_skip()}
				title={m.pomodoro_break_skip()}
			>
				<X class="size-3" />
			</Button>
		</div>
	{/if}

	{#if totalActiveCount === 1 && activeSessions.length === 1}
		{@const nowMs = liveClock.nowMs}
		{@const s = activeSessions[0]}
		{@const focus = getFocusMeta(s.focusLevel)}
		{@const snap = timerFlow.getSessionSnapshot(s, nowMs)}
		{@const isCountdown = s.mode === 'countdown' && s.targetSeconds !== null}
		<div
			class="flex h-8 items-center gap-2 rounded-2xl border pr-1 pl-3 text-xs {snap.status ===
			'completed'
				? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
				: snap.status === 'paused'
					? 'border-border bg-muted/60 text-muted-foreground'
					: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}"
		>
			<span class="relative flex size-2 shrink-0" title={focus.label}>
				{#if snap.status === 'running'}
					<span
						class="absolute inline-flex h-full w-full animate-ping rounded-full {focus.dotClass} opacity-75"
					></span>
				{/if}
				<span class="relative inline-flex size-2 rounded-full {focus.dotClass}"></span>
			</span>
			{#if s.activityId}
				<a
					href="/activities/{s.activityId}"
					class="max-w-32 truncate font-medium hover:underline sm:max-w-48"
				>
					{s.activityName}
					{#if s.todoTitle}
						<span class="font-normal opacity-80">· {s.todoTitle}</span>
					{/if}
				</a>
			{:else}
				<span class="max-w-32 truncate font-medium sm:max-w-48">
					{s.activityName}
				</span>
			{/if}
			<button
				type="button"
				onclick={() => timerDialog.openForActiveSession(s)}
				class="font-medium tabular-nums hover:underline"
				title={m.timer_dialog_title()}
			>
				{formatClock(snap.elapsedSeconds)}
			</button>
			{#if isCountdown}
				<button
					type="button"
					onclick={() => timerDialog.openForActiveSession(s)}
					class="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-1.5 py-0.5 text-xs font-medium text-amber-700 tabular-nums hover:bg-amber-500/30 dark:text-amber-300"
					title={m.timer_dialog_title()}
				>
					<Timer class="size-3" />
					{snap.remainingSeconds > 0 ? formatMinSec(snap.remainingSeconds) : m.common_done()}
				</button>
			{/if}
			<Button
				variant="ghost"
				size="icon-xs"
				disabled={timerFlow.busy}
				onclick={() => timerFlow.togglePauseSession(s)}
				aria-label={snap.status === 'paused' ? m.pomodoro_resume() : m.pomodoro_pause()}
				title={snap.status === 'paused' ? m.pomodoro_resume() : m.pomodoro_pause()}
			>
				{#if snap.status === 'paused'}
					<Play class="size-3 fill-current" />
				{:else}
					<Pause class="size-3" />
				{/if}
			</Button>
			<Button
				variant="ghost"
				size="icon-xs"
				class="hover:bg-destructive/15 hover:text-destructive"
				disabled={timerFlow.busy}
				onclick={() => timerFlow.requestStop(s)}
				aria-label={m.dashboard_stop_tracking()}
			>
				<Square class="size-3 fill-current" />
			</Button>
		</div>
	{:else if totalActiveCount === 1 && routineTimer.activeTimers.length === 1}
		{@const rt = routineTimer.activeTimers[0]}
		{@const status = routineTimer.getStatus(rt)}
		{@const focus = getFocusMeta(rt.focusLevel)}
		{@const elapsed = routineTimer.getElapsedSeconds(rt)}
		{@const remaining = routineTimer.getRemainingSeconds(rt)}
		<div
			class="flex h-8 items-center gap-2 rounded-2xl border pr-1 pl-3 text-xs {status ===
			'completed'
				? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
				: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}"
		>
			<span class="relative flex size-2 shrink-0" title={focus.label}>
				{#if status === 'running'}
					<span
						class="absolute inline-flex h-full w-full animate-ping rounded-full {focus.dotClass} opacity-75"
					></span>
				{/if}
				<span class="relative inline-flex size-2 rounded-full {focus.dotClass}"></span>
			</span>
			<button
				type="button"
				onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
				class="max-w-32 truncate font-medium hover:underline sm:max-w-48"
				title={m.timer_open_routine()}
			>
				{rt.routineName}
			</button>
			<button
				type="button"
				onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
				class="font-medium tabular-nums"
			>
				{formatClock(elapsed)}
			</button>
			{#if rt.mode === 'countdown'}
				<button
					type="button"
					onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
					class="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-1.5 py-0.5 text-xs font-medium text-amber-700 tabular-nums hover:bg-amber-500/30 dark:text-amber-300"
					title={m.timer_open_routine_countdown()}
				>
					<Timer class="size-3" />
					{status === 'completed' ? m.common_done() : formatMinSec(remaining)}
				</button>
			{:else if status === 'paused'}
				<span class="text-xs opacity-80">{m.routine_timer_status_paused()}</span>
			{/if}
			<Button
				variant="ghost"
				size="icon-xs"
				class="text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
				disabled={routineTimer.busyRoutineId === rt.routineId}
				onclick={() => routineTimer.complete(rt.routineId)}
				aria-label={m.routines_quick_complete()}
				title={m.routines_quick_complete()}
			>
				<Check class="size-3.5" />
			</Button>
		</div>
	{:else if totalActiveCount > 1}
		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="outline"
						class="gap-2 border-emerald-500/30 bg-emerald-500/10 text-xs font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
					>
						<span class="size-2 animate-pulse rounded-full bg-emerald-500"></span>
						<span>{m.timer_pill_multiple({ count: String(totalActiveCount) })}</span>
						<ChevronDown class="size-3.5 opacity-70" />
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content align="end" class="w-80 p-2">
				<div class="space-y-1">
					{#each activeSessions as s (s.id)}
						{@const nowMs = liveClock.nowMs}
						{@const focus = getFocusMeta(s.focusLevel)}
						{@const snap = timerFlow.getSessionSnapshot(s, nowMs)}
						{@const isCountdown = s.mode === 'countdown' && s.targetSeconds !== null}
						<div
							class="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/60"
						>
							<div class="min-w-0 flex-1">
								{#if s.activityId}
									<a
										href="/activities/{s.activityId}"
										class="flex items-center gap-1.5 truncate text-sm font-medium hover:underline"
									>
										<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
										<span class="truncate">{s.activityName}</span>
									</a>
								{:else}
									<div class="flex items-center gap-1.5 truncate text-sm font-medium">
										<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
										<span class="truncate">{s.activityName}</span>
									</div>
								{/if}
								{#if s.todoTitle}
									<p class="truncate text-xs text-muted-foreground">{s.todoTitle}</p>
								{/if}
								<button
									type="button"
									onclick={() => timerDialog.openForActiveSession(s)}
									class="text-left text-xs text-muted-foreground tabular-nums hover:underline"
								>
									{formatClock(snap.elapsedSeconds)}
									{#if isCountdown}
										· {snap.remainingSeconds > 0
											? m.pomodoro_pill_left({ time: formatMinSec(snap.remainingSeconds) })
											: m.pomodoro_pill_complete()}
									{/if}
									{#if snap.status === 'paused'}
										· {m.active_sessions_paused()}
									{/if}
								</button>
							</div>
							<div class="flex items-center gap-1">
								<Button
									variant="outline"
									size="icon-sm"
									disabled={timerFlow.busy}
									onclick={() => timerFlow.togglePauseSession(s)}
									aria-label={snap.status === 'paused' ? m.pomodoro_resume() : m.pomodoro_pause()}
								>
									{#if snap.status === 'paused'}
										<Play class="size-3.5 fill-current" />
									{:else}
										<Pause class="size-3.5" />
									{/if}
								</Button>
								<Button
									variant="destructive"
									size="sm"
									disabled={timerFlow.busy}
									onclick={() => timerFlow.requestStop(s)}
								>
									<Square class="size-3 fill-current" />
									{m.activities_stop()}
								</Button>
							</div>
						</div>
					{/each}

					{#each routineTimer.activeTimers as rt (rt.routineId)}
						{@const status = routineTimer.getStatus(rt)}
						{@const focus = getFocusMeta(rt.focusLevel)}
						{@const elapsed = routineTimer.getElapsedSeconds(rt)}
						{@const remaining = routineTimer.getRemainingSeconds(rt)}
						<div
							class="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/60"
						>
							<div class="min-w-0 flex-1">
								<button
									type="button"
									onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
									class="flex w-full items-center gap-1.5 truncate text-left text-sm font-medium hover:underline"
								>
									<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
									<span class="truncate">{rt.routineName}</span>
								</button>
								<p class="text-xs text-muted-foreground tabular-nums">
									{m.active_sessions_routine_badge()} · {formatClock(elapsed)}
									{#if rt.mode === 'countdown'}
										· {status === 'completed'
											? m.active_sessions_times_up()
											: m.active_sessions_pomo_left({ time: formatMinSec(remaining) })}
									{:else if status === 'paused'}
										{m.active_sessions_paused()}
									{/if}
								</p>
							</div>
							<Button
								size="sm"
								class="bg-emerald-600 text-white hover:bg-emerald-700"
								disabled={routineTimer.busyRoutineId === rt.routineId}
								onclick={() => routineTimer.complete(rt.routineId)}
							>
								<Check class="size-3.5" />
								{m.routines_quick_complete()}
							</Button>
						</div>
					{/each}
				</div>
			</Popover.Content>
		</Popover.Root>
	{/if}
</div>
