<script lang="ts">
	import { goto } from '$app/navigation';
	import Check from '@lucide/svelte/icons/check';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Timer from '@lucide/svelte/icons/timer';
	import Clock from '@lucide/svelte/icons/clock';
	import Layers from '@lucide/svelte/icons/layers';
	import Layers2 from '@lucide/svelte/icons/layers-2';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import Hash from '@lucide/svelte/icons/hash';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/utils/focus.js';
	import { formatClock, formatDuration } from '#lib/utils/duration.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { TodayAgendaItem } from '#lib/server/services/today.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		item: TodayAgendaItem;
		isNext?: boolean;
		showTimeColumn?: boolean;
		selected?: boolean;
		onSelect?: () => void;
		isSwapSource?: boolean;
		swapModeActive?: boolean;
		canMoveUp?: boolean;
		canMoveDown?: boolean;
		onMoveUp?: (item: TodayAgendaItem) => void;
		onMoveDown?: (item: TodayAgendaItem) => void;
		onStartSwap?: (item: TodayAgendaItem) => void;
		onSwapWith?: (item: TodayAgendaItem) => void;
		onToggleAllowOverlap?: (item: TodayAgendaItem) => void;
		onCompleteItem: (item: TodayAgendaItem) => void;
		onLogDuration: (item: TodayAgendaItem) => void;
		onOpenRoutineTimer: (item: TodayAgendaItem) => void;
		onStartCountdown?: (item: TodayAgendaItem) => void;
		onRunGroup: (groupId: string) => void;
		onChangeTime: (item: TodayAgendaItem) => void;
		onPostponeTomorrow: (item: TodayAgendaItem) => void;
		onPostponeDate: (item: TodayAgendaItem) => void;
		onSkipRoutine: (item: TodayAgendaItem) => void;
		onDeletePlanItem?: (item: TodayAgendaItem) => void;
	}

	let {
		item,
		isNext = false,
		showTimeColumn = false,
		selected = false,
		onSelect,
		isSwapSource = false,
		swapModeActive = false,
		canMoveUp = false,
		canMoveDown = false,
		onMoveUp,
		onMoveDown,
		onStartSwap,
		onSwapWith,
		onToggleAllowOverlap,
		onCompleteItem,
		onLogDuration,
		onOpenRoutineTimer,
		onStartCountdown,
		onRunGroup,
		onChangeTime,
		onPostponeTomorrow,
		onPostponeDate,
		onSkipRoutine,
		onDeletePlanItem
	}: Props = $props();

	let checklistOpen = $state(false);
	let checkedSteps = $state<Record<string, boolean>>({});

	let focus = $derived(getFocusMeta(item.focusLevel));
	let activeRoutineTimer = $derived(
		item.kind === 'ROUTINE' && item.routineId ? routineTimer.getTimer(item.routineId) : null
	);
	let activeRoutineStatus = $derived(
		activeRoutineTimer ? routineTimer.getStatus(activeRoutineTimer) : null
	);
	let isActivityRunning = $derived(
		item.kind === 'PLAN' && item.planItemId
			? timerFlow.activeSessions.some((s) => s.planItemId === item.planItemId)
			: item.kind !== 'ROUTINE' && item.activityId
				? timerFlow.activeSessions.some((s) => s.activityId === item.activityId)
				: false
	);
	let completedStepCount = $derived(
		item.checklistItems.filter((s) => Boolean(checkedSteps[s.id])).length
	);

	let detailHref = $derived.by(() => {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	});

	function startActivityTimer() {
		if (item.kind === 'PLAN' && item.planItemId) {
			timerFlow.requestStartPlanItem({
				planItemId: item.planItemId,
				activityId: item.activityId,
				title: item.title,
				focusLevel: item.focusLevel
			});
			return;
		}
		if (!item.activityId) return;
		timerFlow.requestStart({
			activityId: item.activityId,
			activityName: item.activityName ?? item.title,
			focusLevel: item.focusLevel,
			preselectedTodoId: item.todoId
		});
	}
</script>

<ContextMenu.Root>
	<ContextMenu.Trigger>
		{#snippet child({ props })}
			<div
				{...props}
				data-shortcut-row={item.id}
				data-selected={selected ? 'true' : undefined}
				onclick={(e) => {
					if (swapModeActive && !isSwapSource && onSwapWith) {
						e.preventDefault();
						e.stopPropagation();
						onSwapWith(item);
						return;
					}
					onSelect?.();
				}}
				class="group -mx-2 px-2 py-3 transition-colors {isSwapSource
					? 'bg-primary/10 ring-1 ring-primary/40'
					: swapModeActive
						? 'cursor-pointer hover:bg-primary/10'
						: 'hover:bg-muted/20'} {SHORTCUT_ROW_CLASS}"
			>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex min-w-0 flex-1 items-start gap-2.5">
						{#if showTimeColumn}
							{@const endTime = addMinutesToHm(item.time, item.estimatedMinutes)}
							<button
								type="button"
								onclick={() => onChangeTime(item)}
								title={endTime
									? m.today_agenda_change_time_span({ start: item.time ?? '', end: endTime })
									: m.today_agenda_change_time()}
								class="mt-0.5 w-12 shrink-0 text-left leading-tight tabular-nums transition-colors hover:text-foreground hover:underline {isNext
									? 'text-foreground'
									: 'text-muted-foreground'}"
							>
								<span class="block text-sm font-medium">{item.time}</span>
								{#if endTime}
									<span class="block text-[11px] font-normal text-muted-foreground/70">
										{endTime}
									</span>
								{/if}
							</button>
						{/if}

						{#if item.kind === 'ROUTINE'}
							<Button
								type="button"
								variant="default"
								size="icon"
								onclick={() => onOpenRoutineTimer(item)}
								class="mt-0.5 shrink-0 {activeRoutineTimer
									? 'bg-emerald-600 text-white hover:bg-emerald-700'
									: ''}"
								title={activeRoutineTimer ? m.timer_open_active() : m.timer_start_timer()}
								aria-label={activeRoutineTimer ? m.timer_open_active() : m.timer_start_timer()}
							>
								{#if activeRoutineTimer}
									<Timer class="size-3.5" />
								{:else}
									<Play class="size-3.5 fill-current" />
								{/if}
							</Button>
						{:else if item.activityId || item.planItemId}
							{#if isActivityRunning}
								<Button
									type="button"
									variant="destructive"
									size="icon"
									disabled={timerFlow.busy}
									onclick={() =>
										item.kind === 'PLAN' && item.planItemId
											? timerFlow.requestStopByPlanItemId(item.planItemId, item.title)
											: timerFlow.requestStopByActivityId(
													item.activityId!,
													item.activityName ?? item.title
												)}
									class="mt-0.5 shrink-0"
									title={m.timer_stop_timer()}
									aria-label={m.timer_stop_timer()}
								>
									<Square class="size-3 fill-current" />
								</Button>
							{:else}
								<Button
									type="button"
									variant="default"
									size="icon"
									disabled={timerFlow.busy}
									onclick={startActivityTimer}
									class="mt-0.5 shrink-0"
									title={m.timer_start_timer()}
									aria-label={m.timer_start_timer()}
								>
									<Play class="size-3.5 fill-current" />
								</Button>
							{/if}
						{:else}
							<span
								class="mt-0.5 flex size-7 shrink-0 items-center justify-center text-muted-foreground/45"
								aria-hidden="true"
							>
								<Clock class="size-3.5" />
							</span>
						{/if}

						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
								<span class="size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
								></span>

								{#if detailHref}
									<a href={detailHref} class="text-sm font-medium hover:underline">
										{item.title}
									</a>
								{:else}
									<span class="text-sm font-medium">{item.title}</span>
								{/if}

								{#if activeRoutineTimer}
									<button
										type="button"
										onclick={() => onOpenRoutineTimer(item)}
										class="inline-flex h-5 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 text-xs font-medium text-emerald-700 tabular-nums transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
									>
										{#if activeRoutineStatus === 'running'}
											<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
										{/if}
										{activeRoutineStatus === 'paused'
											? m.routine_timer_status_paused()
											: m.routine_timer_status_tracking()}
										{formatClock(routineTimer.getElapsedSeconds(activeRoutineTimer))}
									</button>
								{/if}

								{#if isNext}
									<Badge variant="default" class="h-5 px-1.5 text-xs">
										{m.today_agenda_up_next()}
									</Badge>
								{/if}

								{#if item.isOverdue}
									<Badge
										variant="outline"
										class="h-5 border-amber-400/50 bg-amber-500/10 px-1.5 text-xs text-amber-700 dark:text-amber-300"
									>
										{item.daysOverdue > 0
											? m.routines_status_overdue({ days: String(item.daysOverdue) })
											: m.today_agenda_overdue()}
									</Badge>
								{/if}

								{#if item.kind === 'ROUTINE'}
									{#if item.groups.length > 0}
										{#each item.groups as grp (grp.id)}
											<button
												type="button"
												onclick={() => onRunGroup(grp.id)}
												title={m.today_agenda_run_group_tooltip({ name: grp.name })}
												class="inline-flex h-5 items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
											>
												<Layers class="size-2.5" />
												{grp.name}
											</button>
										{/each}
									{:else}
										<Badge
											variant="outline"
											class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
										>
											{m.active_sessions_routine_badge()}
										</Badge>
									{/if}
								{:else if item.kind === 'TODO'}
									<a
										href="/activities/{item.activityId}"
										class="inline-flex h-5 items-center rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
									>
										{item.activityName}
									</a>
								{:else}
									<Badge
										variant="outline"
										class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
									>
										{item.subtitle === 'Event'
											? m.calendar_type_event()
											: item.subtitle === 'Activity Block'
												? m.calendar_type_work_target()
												: (item.subtitle ?? m.today_agenda_plan_badge())}
									</Badge>
								{/if}
							</div>

							<div class="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
								{#if item.categoryName}
									<span class="inline-flex items-center gap-1">
										<CategoryIcon icon={item.categoryIcon} class="size-3 opacity-80" />
										{item.categoryName}
									</span>
								{/if}
								{#if item.estimatedMinutes}
									<span class="tabular-nums">~{item.estimatedMinutes}m</span>
								{/if}
								{#if item.allowOverlap}
									<span
										class="inline-flex items-center gap-0.5 text-muted-foreground"
										title={m.schedule_parallel_tooltip()}
									>
										<Layers2 class="size-3 opacity-80" />
										{m.schedule_parallel_badge()}
									</span>
								{/if}
								{#if item.trackedSeconds > 0}
									<span class="text-foreground tabular-nums">
										{m.todos_tracked_duration({ duration: formatDuration(item.trackedSeconds) })}
									</span>
								{/if}
								{#if !showTimeColumn && item.timeSlot !== 'FLEXIBLE'}
									<span>{getTimeSlotMeta(item.timeSlot).label}</span>
								{/if}
								{#if item.checklistItems.length > 0}
									<button
										type="button"
										onclick={() => (checklistOpen = !checklistOpen)}
										class="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-foreground/80 transition-colors hover:bg-muted"
									>
										<ListChecks class="size-3" />
										{m.today_agenda_steps_count({
											done: String(completedStepCount),
											total: String(item.checklistItems.length)
										})}
									</button>
								{/if}
								{#each item.tags as tag (tag.id)}
									<span class="inline-flex items-center gap-0.5">
										<Hash class="size-2.5 opacity-70" />{tag.name}
									</span>
								{/each}
							</div>
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						{#if canMoveUp || canMoveDown}
							<div
								class="flex items-center transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
							>
								<Button
									variant="ghost"
									size="icon-sm"
									class="size-7 text-muted-foreground"
									disabled={!canMoveUp}
									onclick={() => onMoveUp?.(item)}
									title={m.tomorrow_row_move_up()}
									aria-label={m.tomorrow_row_move_up()}
								>
									<ArrowUp class="size-3.5" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									class="size-7 text-muted-foreground"
									disabled={!canMoveDown}
									onclick={() => onMoveDown?.(item)}
									title={m.tomorrow_row_move_down()}
									aria-label={m.tomorrow_row_move_down()}
								>
									<ArrowDown class="size-3.5" />
								</Button>
							</div>
						{/if}

						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button
										{...props}
										variant="ghost"
										size="icon"
										class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100 lg:data-[state=open]:opacity-100"
										aria-label={m.common_actions()}
									>
										<MoreHorizontal class="size-4" />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								{#if item.kind === 'ROUTINE'}
									<DropdownMenu.Item onclick={() => onCompleteItem(item)}>
										<Check class="size-4 text-emerald-600" />
										{m.routines_quick_complete()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="today.complete" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
									<DropdownMenu.Item onclick={() => onLogDuration(item)}>
										<Clock class="size-4" />
										{m.today_agenda_complete_duration()}
									</DropdownMenu.Item>
									<DropdownMenu.Item onclick={() => onOpenRoutineTimer(item)}>
										<Timer class="size-4" />
										{m.routines_timer()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="today.openTimer" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
									{#if onStartCountdown}
										<DropdownMenu.Item onclick={() => onStartCountdown(item)}>
											<Clock class="size-4 text-amber-500" />
											{m.timer_start_countdown()}
											<DropdownMenu.Shortcut>
												<ShortcutHint id="today.countdown" variant="menu" />
											</DropdownMenu.Shortcut>
										</DropdownMenu.Item>
									{/if}
									{#each item.groups as grp (grp.id)}
										<DropdownMenu.Item onclick={() => onRunGroup(grp.id)}>
											<Layers class="size-4 text-indigo-500" />
											{m.today_agenda_run_group({ name: grp.name })}
										</DropdownMenu.Item>
									{/each}
								{:else}
									{#if item.activityId || item.planItemId}
										<DropdownMenu.Item onclick={startActivityTimer}>
											<Play class="size-4" />
											{m.todos_start_timer()}
											<DropdownMenu.Shortcut>
												<ShortcutHint id="today.timer" variant="menu" />
											</DropdownMenu.Shortcut>
										</DropdownMenu.Item>
										{#if onStartCountdown}
											<DropdownMenu.Item onclick={() => onStartCountdown(item)}>
												<Timer class="size-4 text-amber-500" />
												{m.activities_pomodoro()}
												<DropdownMenu.Shortcut>
													<ShortcutHint id="today.countdown" variant="menu" />
												</DropdownMenu.Shortcut>
											</DropdownMenu.Item>
										{/if}
									{/if}
									<DropdownMenu.Item onclick={() => onCompleteItem(item)}>
										<Check class="size-4 text-emerald-600" />
										{m.todos_mark_done()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="today.complete" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}

								<DropdownMenu.Separator />
								<DropdownMenu.Item onclick={() => onChangeTime(item)}>
									<Clock class="size-4" />
									{item.time ? m.today_agenda_change_time_menu() : m.today_agenda_set_time_menu()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="today.changeTime" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								{#if onStartSwap}
									<DropdownMenu.Item onclick={() => onStartSwap(item)}>
										<ArrowLeftRight class="size-4" />
										{m.schedule_swap_with()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="today.swap" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								{#if onToggleAllowOverlap}
									<DropdownMenu.Item onclick={() => onToggleAllowOverlap(item)}>
										<Layers2 class="size-4" />
										{item.allowOverlap
											? m.schedule_allow_overlap_disable()
											: m.schedule_allow_overlap_enable()}
									</DropdownMenu.Item>
								{/if}
								<DropdownMenu.Item onclick={() => onPostponeTomorrow(item)}>
									<CalendarArrowUp class="size-4" />
									{m.routines_postpone_tomorrow()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="today.postponeTomorrow" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => onPostponeDate(item)}>
									<CalendarDays class="size-4" />
									{m.todos_postpone_date()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="today.postponeDate" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								{#if item.kind === 'ROUTINE'}
									<DropdownMenu.Item onclick={() => onSkipRoutine(item)}>
										<FastForward class="size-4" />
										{m.routines_skip_occurrence()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="today.skipRoutine" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}

								{#if detailHref}
									<DropdownMenu.Separator />
									<DropdownMenu.Item onclick={() => goto(detailHref!)}>
										<ExternalLink class="size-4" />
										{m.common_open_details()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="list.open" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								{#if item.kind === 'PLAN' && item.planItemId && onDeletePlanItem}
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
										<Trash2 class="size-4" />
										{m.common_delete()}
									</DropdownMenu.Item>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				</div>

				{#if checklistOpen && item.checklistItems.length > 0}
					<div class="mt-2.5 ml-8 space-y-1.5 border-l-2 border-muted pl-3">
						{#each item.checklistItems as step (step.id)}
							<label class="flex items-center gap-2 text-xs">
								<Checkbox
									checked={Boolean(checkedSteps[step.id])}
									onCheckedChange={(v) => {
										checkedSteps = { ...checkedSteps, [step.id]: Boolean(v) };
									}}
								/>
								<span class={checkedSteps[step.id] ? 'text-muted-foreground line-through' : ''}>
									{step.label}
								</span>
							</label>
						{/each}
					</div>
				{/if}
			</div>
		{/snippet}
	</ContextMenu.Trigger>

	<ContextMenu.Content>
		{#if item.kind === 'ROUTINE'}
			<ContextMenu.Item onclick={() => onCompleteItem(item)}>
				<Check class="size-4 text-emerald-600" />
				{m.routines_quick_complete()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="today.complete" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
			<ContextMenu.Item onclick={() => onLogDuration(item)}>
				<Clock class="size-4" />
				{m.today_agenda_complete_duration()}
			</ContextMenu.Item>
			<ContextMenu.Item onclick={() => onOpenRoutineTimer(item)}>
				<Timer class="size-4" />
				{m.routines_timer()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="today.openTimer" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
			{#if onStartCountdown}
				<ContextMenu.Item onclick={() => onStartCountdown(item)}>
					<Clock class="size-4 text-amber-500" />
					{m.timer_start_countdown()}
					<ContextMenu.Shortcut>
						<ShortcutHint id="today.countdown" variant="menu" />
					</ContextMenu.Shortcut>
				</ContextMenu.Item>
			{/if}
			{#each item.groups as grp (grp.id)}
				<ContextMenu.Item onclick={() => onRunGroup(grp.id)}>
					<Layers class="size-4 text-indigo-500" />
					{m.today_agenda_run_group({ name: grp.name })}
				</ContextMenu.Item>
			{/each}
		{:else}
			{#if item.activityId || item.planItemId}
				<ContextMenu.Item onclick={startActivityTimer}>
					<Play class="size-4" />
					{m.todos_start_timer()}
					<ContextMenu.Shortcut>
						<ShortcutHint id="today.timer" variant="menu" />
					</ContextMenu.Shortcut>
				</ContextMenu.Item>
				{#if onStartCountdown}
					<ContextMenu.Item onclick={() => onStartCountdown(item)}>
						<Timer class="size-4 text-amber-500" />
						{m.activities_pomodoro()}
						<ContextMenu.Shortcut>
							<ShortcutHint id="today.countdown" variant="menu" />
						</ContextMenu.Shortcut>
					</ContextMenu.Item>
				{/if}
			{/if}
			<ContextMenu.Item onclick={() => onCompleteItem(item)}>
				<Check class="size-4 text-emerald-600" />
				{m.todos_mark_done()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="today.complete" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}

		<ContextMenu.Separator />
		<ContextMenu.Item onclick={() => onChangeTime(item)}>
			<Clock class="size-4" />
			{item.time ? m.today_agenda_change_time_menu() : m.today_agenda_set_time_menu()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="today.changeTime" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		{#if onStartSwap}
			<ContextMenu.Item onclick={() => onStartSwap(item)}>
				<ArrowLeftRight class="size-4" />
				{m.schedule_swap_with()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="today.swap" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if onToggleAllowOverlap}
			<ContextMenu.Item onclick={() => onToggleAllowOverlap(item)}>
				<Layers2 class="size-4" />
				{item.allowOverlap ? m.schedule_allow_overlap_disable() : m.schedule_allow_overlap_enable()}
			</ContextMenu.Item>
		{/if}
		<ContextMenu.Item onclick={() => onPostponeTomorrow(item)}>
			<CalendarArrowUp class="size-4" />
			{m.routines_postpone_tomorrow()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="today.postponeTomorrow" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => onPostponeDate(item)}>
			<CalendarDays class="size-4" />
			{m.todos_postpone_date()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="today.postponeDate" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		{#if item.kind === 'ROUTINE'}
			<ContextMenu.Item onclick={() => onSkipRoutine(item)}>
				<FastForward class="size-4" />
				{m.routines_skip_occurrence()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="today.skipRoutine" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}

		{#if detailHref}
			<ContextMenu.Separator />
			<ContextMenu.Item onclick={() => goto(detailHref!)}>
				<ExternalLink class="size-4" />
				{m.common_open_details()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="list.open" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'PLAN' && item.planItemId && onDeletePlanItem}
			<ContextMenu.Separator />
			<ContextMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
				<Trash2 class="size-4" />
				{m.common_delete()}
			</ContextMenu.Item>
		{/if}
	</ContextMenu.Content>
</ContextMenu.Root>
