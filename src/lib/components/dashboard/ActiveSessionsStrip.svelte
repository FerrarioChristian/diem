<script lang="ts">
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Timer from '@lucide/svelte/icons/timer';
	import X from '@lucide/svelte/icons/x';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { isTimerForgotten } from '#lib/domain/timer.js';
	import { formatClock, formatDuration, formatMinSec } from '#lib/utils/duration.js';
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
		sessions: ActiveSessionView[];
	}

	let { sessions }: Props = $props();

	let totalActiveCount = $derived(sessions.length + routineTimer.activeTimers.length);
</script>

{#if totalActiveCount > 0}
	{@const nowMs = liveClock.nowMs}
	{@const forgottenSessions = sessions.filter(
		(s) =>
			!timerFlow.isForgottenDismissed(s.id) &&
			isTimerForgotten(timerFlow.getSessionSnapshot(s, nowMs).elapsedSeconds)
	)}
	{@const forgottenRoutines = routineTimer.activeTimers.filter(
		(rt) =>
			!timerFlow.isForgottenDismissed(rt.id) &&
			isTimerForgotten(routineTimer.getElapsedSeconds(rt, nowMs))
	)}
	<section class="space-y-2">
		{#each forgottenSessions as s (s.id)}
			{@const snap = timerFlow.getSessionSnapshot(s, nowMs)}
			<Alert.Root class="border-amber-500/40 bg-amber-500/10">
				<AlertTriangle class="size-4 text-amber-600 dark:text-amber-400" />
				<Alert.Title>{m.timer_forgotten_title()}</Alert.Title>
				<Alert.Description class="space-y-2">
					<p>
						{m.timer_forgotten_desc({
							name: s.activityName,
							duration: formatDuration(snap.elapsedSeconds)
						})}
					</p>
					<div class="flex flex-wrap items-center gap-1.5">
						<Button
							size="xs"
							variant="default"
							disabled={timerFlow.busy}
							onclick={() => timerFlow.requestStop(s, { adjustDuration: true })}
						>
							{m.timer_forgotten_fix_stop()}
						</Button>
						<Button
							size="xs"
							variant="outline"
							class="text-destructive hover:text-destructive"
							disabled={timerFlow.busy}
							onclick={() => {
								timerDialog.clearPomodoroForSession(s);
								void timerFlow.discardSession(s);
							}}
						>
							{m.timer_discard()}
						</Button>
						<Button size="xs" variant="ghost" onclick={() => timerFlow.dismissForgotten(s.id)}>
							{m.timer_forgotten_ignore()}
						</Button>
					</div>
				</Alert.Description>
			</Alert.Root>
		{/each}

		{#each forgottenRoutines as rt (rt.id)}
			{@const elapsed = routineTimer.getElapsedSeconds(rt, nowMs)}
			<Alert.Root class="border-amber-500/40 bg-amber-500/10">
				<AlertTriangle class="size-4 text-amber-600 dark:text-amber-400" />
				<Alert.Title>{m.timer_forgotten_title()}</Alert.Title>
				<Alert.Description class="space-y-2">
					<p>
						{m.timer_forgotten_desc({
							name: rt.routineName,
							duration: formatDuration(elapsed)
						})}
					</p>
					<div class="flex flex-wrap items-center gap-1.5">
						<Button
							size="xs"
							variant="default"
							disabled={routineTimer.busyRoutineId === rt.routineId}
							onclick={() => {
								timerDialog.clearPomodoroForRoutine(rt.routineId);
								void routineTimer.complete(rt.routineId, Math.max(1, rt.estimatedMinutes) * 60);
							}}
						>
							{m.timer_forgotten_complete_estimate({ minutes: String(rt.estimatedMinutes) })}
						</Button>
						<Button
							size="xs"
							variant="outline"
							class="text-destructive hover:text-destructive"
							disabled={routineTimer.busyRoutineId === rt.routineId}
							onclick={() => {
								timerDialog.clearPomodoroForRoutine(rt.routineId);
								void routineTimer.discard(rt.routineId);
							}}
						>
							{m.timer_discard()}
						</Button>
						<Button size="xs" variant="ghost" onclick={() => timerFlow.dismissForgotten(rt.id)}>
							{m.timer_forgotten_ignore()}
						</Button>
					</div>
				</Alert.Description>
			</Alert.Root>
		{/each}

		<div class="flex items-center gap-1.5">
			<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
			<h2 class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
				{m.dashboard_active_sessions()}
			</h2>
		</div>

		<div class="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
			{#each sessions as s (s.id)}
				{@const focus = getFocusMeta(s.focusLevel)}
				{@const snap = timerFlow.getSessionSnapshot(s, nowMs)}
				{@const pomo = timerDialog.getPomodoroForSession(s)}
				{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
				{@const isCountdown = s.mode === 'countdown' && s.targetSeconds !== null}
				{@const barPercent = breakSnap
					? breakSnap.progressPercent
					: isCountdown
						? snap.progressPercent
						: 0}
				<div
					class="relative overflow-hidden rounded-xl border border-border bg-card transition-colors"
				>
					<div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
						<div class="min-w-0 flex-1 space-y-0.5">
							<div class="flex items-center gap-1.5">
								<span class="size-1.5 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
								></span>
								{#if s.activityId}
									<a
										href="/activities/{s.activityId}"
										class="truncate text-sm font-medium hover:underline"
									>
										{s.activityName}
									</a>
								{:else}
									<span class="truncate text-sm font-medium">{s.activityName}</span>
								{/if}
								{#if s.todoTitle}
									<span class="truncate text-xs text-muted-foreground">· {s.todoTitle}</span>
								{/if}
							</div>

							<div class="flex items-center gap-2 text-xs">
								<button
									type="button"
									onclick={() => timerDialog.openForActiveSession(s)}
									class="inline-flex items-center gap-1.5 font-medium tabular-nums hover:underline {breakSnap
										? 'text-emerald-600 dark:text-emerald-400'
										: snap.status === 'completed'
											? 'text-amber-600 dark:text-amber-400'
											: snap.status === 'paused'
												? 'text-muted-foreground'
												: 'text-foreground'}"
									title={m.timer_dialog_title()}
								>
									{#if breakSnap}
										<Coffee class="size-3 shrink-0" />
										<span>
											{m.timer_break_label()}
											{breakSnap.remainingSeconds > 0
												? formatMinSec(breakSnap.remainingSeconds)
												: m.common_done()}
										</span>
									{:else if isCountdown}
										<Timer class="size-3 shrink-0 text-amber-500" />
										<span>
											{snap.remainingSeconds > 0
												? snap.remainingSeconds >= 3600
													? formatClock(snap.remainingSeconds)
													: formatMinSec(snap.remainingSeconds)
												: m.active_sessions_times_up()}
										</span>
									{:else}
										<span>{formatClock(snap.elapsedSeconds)}</span>
									{/if}
								</button>

								{#if pomo}
									<span class="text-muted-foreground tabular-nums">
										· {pomo.totalCycles
											? `${pomo.currentCycle}/${pomo.totalCycles}`
											: m.pomodoro_cycle_open({ current: String(pomo.currentCycle) })}
									</span>
								{:else if snap.status === 'paused'}
									<span class="text-muted-foreground">· {m.active_sessions_paused()}</span>
								{/if}
							</div>
						</div>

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
									variant="outline"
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

					{#if isCountdown || breakSnap}
						<div class="h-0.5 w-full bg-muted/70">
							<div
								class="h-full transition-[width] duration-500 {breakSnap
									? 'bg-emerald-500'
									: 'bg-amber-500'}"
								style="width: {barPercent}%"
							></div>
						</div>
					{/if}
				</div>
			{/each}

			{#each routineTimer.activeTimers as rt (rt.routineId)}
				{@const focus = getFocusMeta(rt.focusLevel)}
				{@const snap = routineTimer.getSnapshot(rt, nowMs)}
				{@const pomo = timerDialog.getPomodoroForRoutine(rt.routineId)}
				{@const breakSnap = timerDialog.getBreakSnapshotForMeta(pomo, nowMs)}
				{@const isCountdown = rt.mode === 'countdown'}
				{@const barPercent = breakSnap
					? breakSnap.progressPercent
					: isCountdown
						? snap.progressPercent
						: 0}
				<div
					class="relative overflow-hidden rounded-xl border border-border bg-card transition-colors"
				>
					<div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
						<div class="min-w-0 flex-1 space-y-0.5">
							<div class="flex items-center gap-1.5">
								<span class="size-1.5 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
								></span>
								<button
									type="button"
									onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
									class="truncate text-left text-sm font-medium hover:underline"
									title={m.timer_open_routine()}
								>
									{rt.routineName}
								</button>
							</div>

							<div class="flex items-center gap-2 text-xs">
								<button
									type="button"
									onclick={() => timerDialog.openForActiveRoutine(rt.routineId)}
									class="inline-flex items-center gap-1.5 font-medium tabular-nums hover:underline {breakSnap
										? 'text-emerald-600 dark:text-emerald-400'
										: snap.status === 'completed'
											? 'text-amber-600 dark:text-amber-400'
											: snap.status === 'paused'
												? 'text-muted-foreground'
												: 'text-foreground'}"
								>
									{#if breakSnap}
										<Coffee class="size-3 shrink-0" />
										<span>
											{m.timer_break_label()}
											{breakSnap.remainingSeconds > 0
												? formatMinSec(breakSnap.remainingSeconds)
												: m.common_done()}
										</span>
									{:else if isCountdown}
										<Timer class="size-3 shrink-0 text-amber-500" />
										<span>
											{snap.remainingSeconds > 0
												? snap.remainingSeconds >= 3600
													? formatClock(snap.remainingSeconds)
													: formatMinSec(snap.remainingSeconds)
												: m.active_sessions_times_up()}
										</span>
									{:else}
										<span>{formatClock(snap.elapsedSeconds)}</span>
									{/if}
								</button>

								{#if pomo}
									<span class="text-muted-foreground tabular-nums">
										· {pomo.totalCycles
											? `${pomo.currentCycle}/${pomo.totalCycles}`
											: m.pomodoro_cycle_open({ current: String(pomo.currentCycle) })}
									</span>
								{:else if rt.checklistItems.length > 0}
									<span class="text-muted-foreground tabular-nums">
										· {rt.checkedItemIds.length}/{rt.checklistItems.length}
									</span>
								{:else if snap.status === 'paused'}
									<span class="text-muted-foreground">· {m.active_sessions_paused()}</span>
								{/if}
							</div>
						</div>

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
							<Button
								variant="ghost"
								size="icon-xs"
								class="text-muted-foreground hover:text-destructive"
								disabled={routineTimer.busyRoutineId === rt.routineId}
								onclick={() => {
									timerDialog.clearPomodoroForRoutine(rt.routineId);
									void routineTimer.discard(rt.routineId);
								}}
								title={m.timer_discard()}
								aria-label={m.timer_discard()}
							>
								<X class="size-3.5" />
							</Button>
						</div>
					</div>

					{#if isCountdown || breakSnap}
						<div class="h-0.5 w-full bg-muted/70">
							<div
								class="h-full transition-[width] duration-500 {breakSnap
									? 'bg-emerald-500'
									: 'bg-amber-500'}"
								style="width: {barPercent}%"
							></div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</section>
{/if}
