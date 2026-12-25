<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { formatClock, formatMinSec } from '#lib/utils/duration.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import {
		getRoutineTargetKey,
		getSessionTargetKey,
		timerDialog
	} from '#lib/stores/timer-dialog.svelte.js';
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
	{#if totalActiveCount === 1 && activeSessions.length === 1}
		{@const nowMs = liveClock.nowMs}
		{@const s = activeSessions[0]}
		{@const snap = timerFlow.getSessionSnapshot(s, nowMs)}
		{@const pomo = timerDialog.getPomodoroForSession(s)}
		{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
		{@const isCountdown = s.mode === 'countdown' && s.targetSeconds !== null}
		<div
			class="flex h-8 items-center gap-2 rounded-full border border-border bg-secondary/70 pr-1 pl-2.5 text-xs text-foreground"
		>
			<button
				type="button"
				onclick={() => timerDialog.openForActiveSession(s)}
				class="flex min-w-0 items-center gap-2 hover:opacity-80"
				title={m.timer_dialog_title()}
			>
				{#if breakSnap}
					<Coffee class="size-3.5 shrink-0 text-emerald-500" />
				{:else}
					<span class="relative flex size-2 shrink-0">
						{#if snap.status === 'running'}
							<span
								class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75"
							></span>
						{/if}
						<span
							class="relative inline-flex size-2 rounded-full {snap.status === 'completed'
								? 'bg-amber-500'
								: snap.status === 'paused'
									? 'bg-muted-foreground/50'
									: 'bg-emerald-500'}"
						></span>
					</span>
				{/if}

				<span class="max-w-28 truncate font-medium sm:max-w-44">
					{s.activityName}
				</span>

				<span
					class="shrink-0 font-medium tabular-nums {breakSnap
						? 'text-emerald-600 dark:text-emerald-400'
						: snap.status === 'completed'
							? 'text-amber-600 dark:text-amber-400'
							: snap.status === 'paused'
								? 'text-muted-foreground'
								: 'text-foreground'}"
				>
					{#if breakSnap}
						{breakSnap.remainingSeconds > 0
							? formatMinSec(breakSnap.remainingSeconds)
							: m.common_done()}
					{:else if isCountdown}
						{snap.remainingSeconds > 0
							? snap.remainingSeconds >= 3600
								? formatClock(snap.remainingSeconds)
								: formatMinSec(snap.remainingSeconds)
							: '00:00'}
					{:else}
						{formatClock(snap.elapsedSeconds)}
					{/if}
				</span>

				{#if pomo?.totalCycles}
					<span class="hidden text-muted-foreground tabular-nums sm:inline">
						{pomo.currentCycle}/{pomo.totalCycles}
					</span>
				{/if}
			</button>

			<div class="flex items-center gap-0.5 border-l border-border/70 pl-1">
				{#if pomo}
					<Button
						variant="ghost"
						size="icon-xs"
						class="text-muted-foreground hover:text-foreground"
						disabled={timerFlow.busy || timerDialog.busy}
						onclick={() => {
							const key = getSessionTargetKey(s);
							if (breakSnap) {
								void timerDialog.startNextPomodoroCycleForKey(key);
							} else {
								timerDialog.startPomodoroBreakForKey(key);
							}
						}}
						aria-label={breakSnap ? m.pomodoro_resume() : m.pomodoro_pause()}
						title={breakSnap
							? m.timer_next_cycle_btn({ next: String(pomo.currentCycle + 1) })
							: m.timer_break_tooltip({ minutes: String(pomo.breakMinutes) })}
					>
						{#if breakSnap}
							<Play class="size-3 fill-current" />
						{:else}
							<Coffee class="size-3" />
						{/if}
					</Button>
				{:else}
					<Button
						variant="ghost"
						size="icon-xs"
						class="text-muted-foreground hover:text-foreground"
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
				{/if}

				<Button
					variant="ghost"
					size="icon-xs"
					class="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
					disabled={timerFlow.busy}
					onclick={() => {
						timerDialog.clearPomodoroForSession(s);
						timerFlow.requestStop(s);
					}}
					aria-label={m.activities_stop()}
					title={m.activities_stop()}
				>
					<Square class="size-2.5 fill-current" />
				</Button>
			</div>
		</div>
	{:else if totalActiveCount === 1 && routineTimer.activeTimers.length === 1}
		{@const nowMs = liveClock.nowMs}
		{@const rt = routineTimer.activeTimers[0]}
		{@const snap = routineTimer.getSnapshot(rt, nowMs)}
		{@const pomo = timerDialog.getPomodoroForRoutine(rt.routineId)}
		{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
		{@const isCountdown = rt.mode === 'countdown'}
		<div
			class="flex h-8 items-center gap-2 rounded-full border border-border bg-secondary/70 pr-1 pl-2.5 text-xs text-foreground"
		>
			<button
				type="button"
				onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
				class="flex min-w-0 items-center gap-2 hover:opacity-80"
				title={m.timer_open_routine()}
			>
				{#if breakSnap}
					<Coffee class="size-3.5 shrink-0 text-emerald-500" />
				{:else}
					<span class="relative flex size-2 shrink-0">
						{#if snap.status === 'running'}
							<span
								class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75"
							></span>
						{/if}
						<span
							class="relative inline-flex size-2 rounded-full {snap.status === 'completed'
								? 'bg-amber-500'
								: snap.status === 'paused'
									? 'bg-muted-foreground/50'
									: 'bg-emerald-500'}"
						></span>
					</span>
				{/if}

				<span class="max-w-28 truncate font-medium sm:max-w-44">
					{rt.routineName}
				</span>

				<span
					class="shrink-0 font-medium tabular-nums {breakSnap
						? 'text-emerald-600 dark:text-emerald-400'
						: snap.status === 'completed'
							? 'text-amber-600 dark:text-amber-400'
							: snap.status === 'paused'
								? 'text-muted-foreground'
								: 'text-foreground'}"
				>
					{#if breakSnap}
						{breakSnap.remainingSeconds > 0
							? formatMinSec(breakSnap.remainingSeconds)
							: m.common_done()}
					{:else if isCountdown}
						{snap.remainingSeconds > 0
							? snap.remainingSeconds >= 3600
								? formatClock(snap.remainingSeconds)
								: formatMinSec(snap.remainingSeconds)
							: '00:00'}
					{:else}
						{formatClock(snap.elapsedSeconds)}
					{/if}
				</span>
			</button>

			<div class="flex items-center gap-0.5 border-l border-border/70 pl-1">
				<Button
					variant="ghost"
					size="icon-xs"
					class="text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400"
					disabled={routineTimer.busyRoutineId === rt.routineId}
					onclick={() => {
						timerDialog.clearPomodoroForRoutine(rt.routineId);
						void routineTimer.complete(rt.routineId);
					}}
					aria-label={m.routines_quick_complete()}
					title={m.routines_quick_complete()}
				>
					<Check class="size-3.5" />
				</Button>
			</div>
		</div>
	{:else if totalActiveCount > 1}
		<Popover.Root>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="outline"
						size="sm"
						class="h-8 gap-2 rounded-full text-xs font-medium"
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
						{@const pomo = timerDialog.getPomodoroForSession(s)}
						{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
						{@const isCountdown = s.mode === 'countdown' && s.targetSeconds !== null}
						<div
							class="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/60"
						>
							<button
								type="button"
								onclick={() => timerDialog.openForActiveSession(s)}
								class="min-w-0 flex-1 text-left"
							>
								<div class="flex items-center gap-1.5 truncate text-sm font-medium">
									<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
									<span class="truncate">{s.activityName}</span>
								</div>
								<p class="text-xs text-muted-foreground tabular-nums">
									{#if breakSnap}
										{m.timer_break_label()} · {formatMinSec(breakSnap.remainingSeconds)}
									{:else if isCountdown}
										{snap.remainingSeconds > 0
											? snap.remainingSeconds >= 3600
												? formatClock(snap.remainingSeconds)
												: formatMinSec(snap.remainingSeconds)
											: m.active_sessions_times_up()}
									{:else}
										{formatClock(snap.elapsedSeconds)}
									{/if}
									{#if pomo?.totalCycles}
										· {pomo.currentCycle}/{pomo.totalCycles}
									{:else if snap.status === 'paused'}
										· {m.active_sessions_paused()}
									{/if}
								</p>
							</button>
							<div class="flex shrink-0 items-center gap-1">
								{#if pomo}
									<Button
										variant="outline"
										size="icon-xs"
										disabled={timerFlow.busy || timerDialog.busy}
										onclick={() => {
											const key = getSessionTargetKey(s);
											if (breakSnap) {
												void timerDialog.startNextPomodoroCycleForKey(key);
											} else {
												timerDialog.startPomodoroBreakForKey(key);
											}
										}}
										aria-label={breakSnap ? m.pomodoro_resume() : m.pomodoro_pause()}
									>
										{#if breakSnap}
											<Play class="size-3 fill-current" />
										{:else}
											<Coffee class="size-3" />
										{/if}
									</Button>
								{:else}
									<Button
										variant="outline"
										size="icon-xs"
										disabled={timerFlow.busy}
										onclick={() => timerFlow.togglePauseSession(s)}
										aria-label={snap.status === 'paused' ? m.pomodoro_resume() : m.pomodoro_pause()}
									>
										{#if snap.status === 'paused'}
											<Play class="size-3 fill-current" />
										{:else}
											<Pause class="size-3" />
										{/if}
									</Button>
								{/if}
								<Button
									variant="destructive"
									size="xs"
									disabled={timerFlow.busy}
									onclick={() => {
										timerDialog.clearPomodoroForSession(s);
										timerFlow.requestStop(s);
									}}
								>
									<Square class="size-2.5 fill-current" />
									{m.activities_stop()}
								</Button>
							</div>
						</div>
					{/each}

					{#each routineTimer.activeTimers as rt (rt.routineId)}
						{@const nowMs = liveClock.nowMs}
						{@const snap = routineTimer.getSnapshot(rt, nowMs)}
						{@const focus = getFocusMeta(rt.focusLevel)}
						{@const pomo = timerDialog.getPomodoroForRoutine(rt.routineId)}
						{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
						<div
							class="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/60"
						>
							<button
								type="button"
								onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
								class="min-w-0 flex-1 text-left"
							>
								<div class="flex items-center gap-1.5 truncate text-sm font-medium">
									<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
									<span class="truncate">{rt.routineName}</span>
								</div>
								<p class="text-xs text-muted-foreground tabular-nums">
									{#if breakSnap}
										{m.timer_break_label()} · {formatMinSec(breakSnap.remainingSeconds)}
									{:else if rt.mode === 'countdown'}
										{snap.remainingSeconds > 0
											? formatMinSec(snap.remainingSeconds)
											: m.active_sessions_times_up()}
									{:else}
										{formatClock(snap.elapsedSeconds)}
									{/if}
								</p>
							</button>
							<div class="flex shrink-0 items-center gap-1">
								{#if pomo}
									<Button
										variant="outline"
										size="icon-xs"
										disabled={routineTimer.busyRoutineId === rt.routineId}
										onclick={() => {
											const key = getRoutineTargetKey(rt.routineId);
											if (breakSnap) {
												void timerDialog.startNextPomodoroCycleForKey(key);
											} else {
												timerDialog.startPomodoroBreakForKey(key);
											}
										}}
										aria-label={breakSnap ? m.pomodoro_resume() : m.pomodoro_pause()}
									>
										{#if breakSnap}
											<Play class="size-3 fill-current" />
										{:else}
											<Coffee class="size-3" />
										{/if}
									</Button>
								{/if}
								<Button
									size="xs"
									class="bg-emerald-600 text-white hover:bg-emerald-700"
									disabled={routineTimer.busyRoutineId === rt.routineId}
									onclick={() => {
										timerDialog.clearPomodoroForRoutine(rt.routineId);
										void routineTimer.complete(rt.routineId);
									}}
								>
									<Check class="size-3" />
									{m.routines_quick_complete()}
								</Button>
							</div>
						</div>
					{/each}
				</div>
			</Popover.Content>
		</Popover.Root>
	{/if}
</div>
