<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import Clock from '@lucide/svelte/icons/clock';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Flag from '@lucide/svelte/icons/flag';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Layers from '@lucide/svelte/icons/layers';
	import Layers2 from '@lucide/svelte/icons/layers-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CalendarOff from '@lucide/svelte/icons/calendar-off';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Hash from '@lucide/svelte/icons/hash';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { formatHotkeyInline, isMacPlatform } from '#lib/shortcuts/format.js';
	import { SHORTCUT_DEFS } from '#lib/shortcuts/registry.js';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/ui/focus.js';
	import type { TomorrowPlanItem } from '#lib/server/services/tomorrow.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		item: TomorrowPlanItem;
		todayStr?: string;
		showTimeColumn?: boolean;
		selected?: boolean;
		onSelect?: () => void;
		isSwapSource?: boolean;
		swapModeActive?: boolean;
		onStartSwap?: (item: TomorrowPlanItem) => void;
		onSwapWith?: (item: TomorrowPlanItem) => void;
		onToggleAllowOverlap?: (item: TomorrowPlanItem) => void;
		snapAfterTime?: string | null;
		canMoveUp?: boolean;
		canMoveDown?: boolean;
		onMoveUp?: (item: TomorrowPlanItem) => void;
		onMoveDown?: (item: TomorrowPlanItem) => void;
		onChangeTime: (item: TomorrowPlanItem) => void;
		onSnapToTime?: (item: TomorrowPlanItem, targetTime: string) => void;
		onEditEstimate: (item: TomorrowPlanItem) => void;
		onPostponePlusOne: (item: TomorrowPlanItem) => void;
		onPostponeDate: (item: TomorrowPlanItem) => void;
		onUnplanTodo?: (item: TomorrowPlanItem) => void;
		onSkipRoutine?: (item: TomorrowPlanItem) => void;
		onDeletePlanItem?: (item: TomorrowPlanItem) => void;
		onFilterGroup?: (groupId: string) => void;
	}

	let {
		item,
		todayStr = '',
		showTimeColumn = false,
		selected = false,
		onSelect,
		isSwapSource = false,
		swapModeActive = false,
		onStartSwap,
		onSwapWith,
		onToggleAllowOverlap,
		snapAfterTime = null,
		canMoveUp = false,
		canMoveDown = false,
		onMoveUp,
		onMoveDown,
		onChangeTime,
		onSnapToTime,
		onEditEstimate,
		onPostponePlusOne,
		onPostponeDate,
		onUnplanTodo,
		onSkipRoutine,
		onDeletePlanItem,
		onFilterGroup
	}: Props = $props();

	let isMac = $state(false);
	onMount(() => {
		isMac = isMacPlatform();
	});
	const moveUpHint = $derived(formatHotkeyInline(SHORTCUT_DEFS['tomorrow.moveUp'].hotkey, isMac));
	const moveDownHint = $derived(
		formatHotkeyInline(SHORTCUT_DEFS['tomorrow.moveDown'].hotkey, isMac)
	);

	let focus = $derived(getFocusMeta(item.focusLevel));
	let isDueOverdue = $derived(Boolean(item.dueDate && todayStr && item.dueDate < todayStr));
	let isDueSoon = $derived(
		Boolean(
			item.dueDate && todayStr && item.dueDate >= todayStr && item.dueDate <= item.plannedDate
		)
	);
	let endTime = $derived(addMinutesToHm(item.time, item.estimatedMinutes));

	let detailHref = $derived.by(() => {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	});
	const menuEntries = $derived.by<ActionMenuInput[]>(() => [
		snapAfterTime &&
			onSnapToTime && {
				label: m.tomorrow_row_start_after_prev({ time: snapAfterTime }),
				icon: ArrowDownToLine,
				shortcut: 'tomorrow.snapAfterPrev',
				onSelect: () => onSnapToTime(item, snapAfterTime)
			},
		{
			label: item.time ? m.tomorrow_row_change_start_time() : m.tomorrow_row_set_start_time(),
			icon: Clock,
			shortcut: 'tomorrow.changeTime',
			onSelect: () => onChangeTime(item)
		},
		onStartSwap && {
			label: m.schedule_swap_with(),
			icon: ArrowLeftRight,
			shortcut: 'tomorrow.swap',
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
			label: m.tomorrow_row_edit_duration_menu(),
			icon: SlidersHorizontal,
			shortcut: 'tomorrow.editDuration',
			onSelect: () => onEditEstimate(item)
		},
		{ type: 'separator' },
		{
			label: m.tomorrow_row_push_day_after(),
			icon: CalendarArrowUp,
			shortcut: 'tomorrow.pushNextDay',
			onSelect: () => onPostponePlusOne(item)
		},
		{
			label: m.tomorrow_row_move_to_date(),
			icon: CalendarDays,
			shortcut: 'tomorrow.moveDate',
			onSelect: () => onPostponeDate(item)
		},
		item.kind === 'TODO' &&
			onUnplanTodo && {
				label: m.tomorrow_row_move_to_backlog(),
				icon: CalendarOff,
				shortcut: 'tomorrow.removeOrUnplan',
				onSelect: () => onUnplanTodo(item)
			},
		item.kind === 'ROUTINE' &&
			onSkipRoutine && {
				label: m.tomorrow_row_skip_tomorrow(),
				icon: FastForward,
				shortcut: 'tomorrow.removeOrUnplan',
				onSelect: () => onSkipRoutine(item)
			},
		detailHref && { type: 'separator' as const },
		detailHref && {
			label: m.tomorrow_row_open_details(),
			icon: ExternalLink,
			shortcut: 'list.open',
			onSelect: () => void goto(detailHref)
		},
		item.kind === 'PLAN' && onDeletePlanItem && { type: 'separator' as const },
		item.kind === 'PLAN' &&
			onDeletePlanItem && {
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive' as const,
				shortcut: 'tomorrow.removeOrUnplan',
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
				class="group -mx-2 px-2 py-2.5 transition-colors {isSwapSource
					? 'bg-primary/10 ring-1 ring-primary/40'
					: swapModeActive
						? 'cursor-pointer hover:bg-primary/10'
						: 'hover:bg-muted/20'} {SHORTCUT_ROW_CLASS}"
			>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex min-w-0 flex-1 items-start gap-2.5">
						{#if showTimeColumn}
							<button
								type="button"
								onclick={() => onChangeTime(item)}
								title={endTime
									? m.tomorrow_row_change_start_time_span({ start: item.time ?? '', end: endTime })
									: m.tomorrow_row_change_start_time_label()}
								class="mt-0.5 w-12 shrink-0 text-left leading-tight tabular-nums transition-colors hover:text-foreground hover:underline {item
									.overlappingWith.length > 0
									? 'text-amber-600 dark:text-amber-400'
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

						<span class="mt-2 size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
						></span>

						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
								{#if item.kind === 'TODO' && item.priority === 'HIGH'}
									<Flag
										class="size-3.5 shrink-0 text-amber-500"
										aria-label={m.todos_priority_high()}
									/>
								{/if}

								{#if detailHref}
									<a href={detailHref} class="text-sm font-medium hover:underline">
										{item.title}
									</a>
								{:else}
									<span class="text-sm font-medium">{item.title}</span>
								{/if}

								{#if item.overlappingWith.length > 0}
									<Badge
										variant="outline"
										class="h-5 gap-1 border-amber-500/40 bg-amber-500/10 px-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"
										title={m.tomorrow_row_overlaps({ title: item.overlappingWith.join(', ') })}
									>
										<AlertTriangle class="size-2.5" />
										{m.tomorrow_row_overlaps({ title: item.overlappingWith[0] })}
									</Badge>
								{/if}

								{#if item.isPulledEarly}
									<Badge variant="secondary" class="h-5 px-1.5 text-xs">
										{m.routines_pulled_early()}
									</Badge>
								{/if}
							</div>

							<div
								class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
							>
								{#if item.kind === 'TODO' && item.activityName}
									<a
										href="/activities/{item.activityId}"
										class="font-medium text-foreground/75 hover:text-foreground hover:underline"
									>
										{item.activityName}
									</a>
								{:else if item.kind === 'ROUTINE'}
									{#if item.groups.length > 0}
										{#each item.groups as grp (grp.id)}
											<button
												type="button"
												onclick={() => onFilterGroup?.(grp.id)}
												class="inline-flex items-center gap-1 font-medium text-foreground/75 transition-colors hover:text-foreground hover:underline"
											>
												<Layers class="size-3 opacity-75" />
												{grp.name}
											</button>
										{/each}
									{:else}
										<span>{m.active_sessions_routine_badge()}</span>
									{/if}
								{:else if item.planType === 'WORK_TARGET'}
									<span>{m.calendar_type_work_target()}</span>
								{:else}
									<span>{m.calendar_type_event()}</span>
								{/if}

								{#if item.categoryName}
									<span class="inline-flex items-center gap-1">
										<CategoryIcon icon={item.categoryIcon} class="size-3 opacity-75" />
										{item.categoryName}
									</span>
								{/if}

								<button
									type="button"
									onclick={() => onEditEstimate(item)}
									class="inline-flex items-center gap-1 rounded px-1 py-0.5 tabular-nums transition-colors hover:bg-muted hover:text-foreground"
									title={m.tomorrow_row_edit_duration()}
								>
									<Clock class="size-3" />
									{item.estimatedMinutes
										? `~${item.estimatedMinutes}m`
										: m.tomorrow_row_add_duration()}
								</button>

								{#if item.dueDate}
									<span
										class="inline-flex items-center gap-1 tabular-nums {isDueOverdue
											? 'font-medium text-destructive'
											: isDueSoon
												? 'font-medium text-amber-600 dark:text-amber-400'
												: ''}"
									>
										<Calendar class="size-3 opacity-80" />
										{m.todos_due_short({ date: item.dueDate })}
									</span>
								{/if}

								{#if item.checklistSummary}
									<span class="inline-flex items-center gap-1 tabular-nums">
										<ListChecks class="size-3 opacity-75" />
										{item.checklistSummary.done}/{item.checklistSummary.total}
									</span>
								{/if}

								{#if !showTimeColumn && item.timeSlot !== 'FLEXIBLE'}
									<span>{getTimeSlotMeta(item.timeSlot).label}</span>
								{/if}

								{#if item.allowOverlap}
									<span
										class="inline-flex items-center gap-0.5"
										title={m.schedule_parallel_tooltip()}
									>
										<Layers2 class="size-3 opacity-75" />
										{m.schedule_parallel_badge()}
									</span>
								{/if}

								{#each item.tags as tag (tag.id)}
									<span class="inline-flex items-center gap-0.5 opacity-80">
										<Hash class="size-2.5 opacity-70" />{tag.name}
									</span>
								{/each}
							</div>
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						{#if !showTimeColumn}
							<Button
								variant="ghost"
								size="xs"
								class="text-muted-foreground"
								onclick={() => onChangeTime(item)}
								title={m.tomorrow_row_assign_time()}
							>
								<Clock class="size-3" />
								{m.tomorrow_row_time_btn()}
							</Button>
						{/if}

						{#if canMoveUp || canMoveDown}
							<div
								class="flex items-center transition-opacity lg:opacity-45 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
							>
								<Button
									variant="ghost"
									size="icon-sm"
									class="size-7 text-muted-foreground"
									disabled={!canMoveUp}
									onclick={() => onMoveUp?.(item)}
									title={`${m.tomorrow_row_move_up()} (${moveUpHint})`}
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
									title={`${m.tomorrow_row_move_down()} (${moveDownHint})`}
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
			</div>
		{/snippet}
	</ContextMenu.Trigger>

	<ContextMenu.Content>
		<ActionMenuItems variant="context" entries={menuEntries} />
	</ContextMenu.Content>
</ContextMenu.Root>
