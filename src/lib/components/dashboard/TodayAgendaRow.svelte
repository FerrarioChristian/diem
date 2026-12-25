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
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/ui/focus.js';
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
	function isStepChecked(stepId: string): boolean {
		if (activeRoutineTimer) {
			return activeRoutineTimer.checkedItemIds.includes(stepId);
		}
		return Boolean(checkedSteps[stepId]);
	}

	let completedStepCount = $derived(item.checklistItems.filter((s) => isStepChecked(s.id)).length);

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
	const menuEntries = $derived.by<ActionMenuInput[]>(() => [
		...(item.kind === 'ROUTINE'
			? [
					{
						label: m.routines_quick_complete(),
						icon: Check,
						iconClass: 'text-emerald-600',
						shortcut: 'today.complete' as const,
						onSelect: () => onCompleteItem(item)
					},
					{
						label: m.today_agenda_complete_duration(),
						icon: Clock,
						onSelect: () => onLogDuration(item)
					},
					{
						label: m.routines_timer(),
						icon: Timer,
						shortcut: 'today.openTimer' as const,
						onSelect: () => onOpenRoutineTimer(item)
					},
					onStartCountdown
						? {
								label: m.timer_start_countdown(),
								icon: Clock,
								iconClass: 'text-amber-500',
								shortcut: 'today.countdown' as const,
								onSelect: () => onStartCountdown(item)
							}
						: null,
					...item.groups.map((grp) => ({
						label: m.today_agenda_run_group({ name: grp.name }),
						icon: Layers,
						iconClass: 'text-indigo-500',
						onSelect: () => onRunGroup(grp.id)
					}))
				]
			: [
					item.activityId || item.planItemId
						? isActivityRunning
							? {
									label: m.timer_stop_timer(),
									icon: Square,
									variant: 'destructive' as const,
									shortcut: 'today.timer' as const,
									onSelect: () =>
										item.kind === 'PLAN' && item.planItemId
											? timerFlow.requestStopByPlanItemId(item.planItemId, item.title)
											: timerFlow.requestStopByActivityId(
													item.activityId!,
													item.activityName ?? item.title
												)
								}
							: {
									label: m.todos_start_timer(),
									icon: Play,
									shortcut: 'today.timer' as const,
									onSelect: startActivityTimer
								}
						: null,
					(item.activityId || item.planItemId) && onStartCountdown
						? {
								label: m.activities_pomodoro(),
								icon: Timer,
								iconClass: 'text-amber-500',
								shortcut: 'today.countdown' as const,
								onSelect: () => onStartCountdown(item)
							}
						: null,
					{
						label: m.todos_mark_done(),
						icon: Check,
						iconClass: 'text-emerald-600',
						shortcut: 'today.complete' as const,
						onSelect: () => onCompleteItem(item)
					}
				]),
		{ type: 'separator' },
		{
			label: item.time ? m.today_agenda_change_time_menu() : m.today_agenda_set_time_menu(),
			icon: Clock,
			shortcut: 'today.changeTime',
			onSelect: () => onChangeTime(item)
		},
		onStartSwap && {
			label: m.schedule_swap_with(),
			icon: ArrowLeftRight,
			shortcut: 'today.swap',
			onSelect: () => onStartSwap(item)
		},
		onToggleAllowOverlap && {
			label: item.allowOverlap
				? m.schedule_allow_overlap_disable()
				: m.schedule_allow_overlap_enable(),
			icon: Layers2,
			onSelect: () => onToggleAllowOverlap(item)
		},
		{
			label: m.routines_postpone_tomorrow(),
			icon: CalendarArrowUp,
			shortcut: 'today.postponeTomorrow',
			onSelect: () => onPostponeTomorrow(item)
		},
		{
			label: m.todos_postpone_date(),
			icon: CalendarDays,
			shortcut: 'today.postponeDate',
			onSelect: () => onPostponeDate(item)
		},
		item.kind === 'ROUTINE' && {
			label: m.routines_skip_occurrence(),
			icon: FastForward,
			shortcut: 'today.skipRoutine',
			onSelect: () => onSkipRoutine(item)
		},
		detailHref && { type: 'separator' as const },
		detailHref && {
			label: m.common_open_details(),
			icon: ExternalLink,
			shortcut: 'list.open',
			onSelect: () => void goto(detailHref)
		},
		item.kind === 'PLAN' && item.planItemId && onDeletePlanItem && { type: 'separator' as const },
		item.kind === 'PLAN' &&
			item.planItemId &&
			onDeletePlanItem && {
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive' as const,
				onSelect: () => onDeletePlanItem(item)
			}
	]);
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
									<span class="block text-xs font-normal text-muted-foreground/70">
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
										{item.planItemType === 'EVENT'
											? m.calendar_type_event()
											: item.planItemType === 'WORK_TARGET'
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
								<ActionMenuItems variant="dropdown" entries={menuEntries} />
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				</div>

				{#if checklistOpen && item.checklistItems.length > 0}
					<div class="mt-2.5 ml-8 space-y-1.5 border-l-2 border-muted pl-3">
						{#each item.checklistItems as step (step.id)}
							{@const checked = isStepChecked(step.id)}
							<label class="flex items-center gap-2 text-xs">
								<Checkbox
									{checked}
									onCheckedChange={(v) => {
										const next = Boolean(v);
										if (activeRoutineTimer) {
											void routineTimer.toggleStepForRoutine(
												activeRoutineTimer.routineId,
												step.id,
												next
											);
										} else {
											checkedSteps = { ...checkedSteps, [step.id]: next };
										}
									}}
								/>
								<span class={checked ? 'text-muted-foreground line-through' : ''}>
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
		<ActionMenuItems variant="context" entries={menuEntries} />
	</ContextMenu.Content>
</ContextMenu.Root>
