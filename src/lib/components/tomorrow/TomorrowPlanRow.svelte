<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import Clock from '@lucide/svelte/icons/clock';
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
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { formatHotkeyInline, isMacPlatform } from '#lib/shortcuts/format.js';
	import { SHORTCUT_DEFS } from '#lib/shortcuts/registry.js';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/ui/focus.js';
	import type { TomorrowPlanItem } from '#lib/server/services/tomorrow.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		item: TomorrowPlanItem;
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
	let endTime = $derived(addMinutesToHm(item.time, item.estimatedMinutes));

	let detailHref = $derived.by(() => {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	});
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
									<span class="block text-[11px] font-normal text-muted-foreground/70">
										{endTime}
									</span>
								{/if}
							</button>
						{/if}

						<span class="mt-2 size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
						></span>

						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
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

								{#if item.kind === 'ROUTINE'}
									{#if item.groups.length > 0}
										{#each item.groups as grp (grp.id)}
											<button
												type="button"
												onclick={() => onFilterGroup?.(grp.id)}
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
										class="inline-flex h-5 items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
									>
										{item.activityName}
									</a>
								{:else if item.planType === 'WORK_TARGET'}
									<Badge
										variant="outline"
										class="h-5 border-blue-500/30 bg-blue-500/10 px-1.5 text-xs font-medium text-blue-700 dark:text-blue-300"
									>
										{m.calendar_type_work_target()}
									</Badge>
								{:else}
									<Badge
										variant="outline"
										class="h-5 border-violet-500/30 bg-violet-500/10 px-1.5 text-xs font-medium text-violet-700 dark:text-violet-300"
									>
										{m.calendar_type_event()}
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
								{#if !showTimeColumn && item.timeSlot !== 'FLEXIBLE'}
									<span>{getTimeSlotMeta(item.timeSlot).label}</span>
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
								{#each item.tags as tag (tag.id)}
									<span class="inline-flex items-center gap-0.5">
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
								class="flex items-center transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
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
								{#if snapAfterTime && onSnapToTime}
									<DropdownMenu.Item onclick={() => onSnapToTime(item, snapAfterTime)}>
										<ArrowDownToLine class="size-4" />
										{m.tomorrow_row_start_after_prev({ time: snapAfterTime })}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="tomorrow.snapAfterPrev" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								<DropdownMenu.Item onclick={() => onChangeTime(item)}>
									<Clock class="size-4" />
									{item.time ? m.tomorrow_row_change_start_time() : m.tomorrow_row_set_start_time()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="tomorrow.changeTime" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								{#if onStartSwap}
									<DropdownMenu.Item onclick={() => onStartSwap(item)}>
										<ArrowLeftRight class="size-4" />
										{m.schedule_swap_with()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="tomorrow.swap" variant="menu" />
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
								<DropdownMenu.Item onclick={() => onEditEstimate(item)}>
									<SlidersHorizontal class="size-4" />
									{m.tomorrow_row_edit_duration_menu()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="tomorrow.editDuration" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								<DropdownMenu.Separator />
								<DropdownMenu.Item onclick={() => onPostponePlusOne(item)}>
									<CalendarArrowUp class="size-4" />
									{m.tomorrow_row_push_day_after()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="tomorrow.pushNextDay" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => onPostponeDate(item)}>
									<CalendarDays class="size-4" />
									{m.tomorrow_row_move_to_date()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="tomorrow.moveDate" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								{#if item.kind === 'TODO' && onUnplanTodo}
									<DropdownMenu.Item onclick={() => onUnplanTodo(item)}>
										<CalendarOff class="size-4" />
										{m.tomorrow_row_move_to_backlog()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								{#if item.kind === 'ROUTINE' && onSkipRoutine}
									<DropdownMenu.Item onclick={() => onSkipRoutine(item)}>
										<FastForward class="size-4" />
										{m.tomorrow_row_skip_tomorrow()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								{#if detailHref}
									<DropdownMenu.Separator />
									<DropdownMenu.Item onclick={() => goto(detailHref!)}>
										<ExternalLink class="size-4" />
										{m.tomorrow_row_open_details()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="list.open" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
								{#if item.kind === 'PLAN' && onDeletePlanItem}
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
										<Trash2 class="size-4" />
										{m.common_delete()}
										<DropdownMenu.Shortcut>
											<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
										</DropdownMenu.Shortcut>
									</DropdownMenu.Item>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				</div>
			</div>
		{/snippet}
	</ContextMenu.Trigger>

	<ContextMenu.Content>
		{#if snapAfterTime && onSnapToTime}
			<ContextMenu.Item onclick={() => onSnapToTime(item, snapAfterTime)}>
				<ArrowDownToLine class="size-4" />
				{m.tomorrow_row_start_after_prev({ time: snapAfterTime })}
				<ContextMenu.Shortcut>
					<ShortcutHint id="tomorrow.snapAfterPrev" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		<ContextMenu.Item onclick={() => onChangeTime(item)}>
			<Clock class="size-4" />
			{item.time ? m.tomorrow_row_change_start_time() : m.tomorrow_row_set_start_time()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="tomorrow.changeTime" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		{#if onStartSwap}
			<ContextMenu.Item onclick={() => onStartSwap(item)}>
				<ArrowLeftRight class="size-4" />
				{m.schedule_swap_with()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="tomorrow.swap" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if onToggleAllowOverlap}
			<ContextMenu.Item onclick={() => onToggleAllowOverlap(item)}>
				<Layers2 class="size-4" />
				{item.allowOverlap ? m.schedule_allow_overlap_disable() : m.schedule_allow_overlap_enable()}
			</ContextMenu.Item>
		{/if}
		<ContextMenu.Item onclick={() => onEditEstimate(item)}>
			<SlidersHorizontal class="size-4" />
			{m.tomorrow_row_edit_duration_menu()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="tomorrow.editDuration" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Separator />
		<ContextMenu.Item onclick={() => onPostponePlusOne(item)}>
			<CalendarArrowUp class="size-4" />
			{m.tomorrow_row_push_day_after()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="tomorrow.pushNextDay" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => onPostponeDate(item)}>
			<CalendarDays class="size-4" />
			{m.tomorrow_row_move_to_date()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="tomorrow.moveDate" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		{#if item.kind === 'TODO' && onUnplanTodo}
			<ContextMenu.Item onclick={() => onUnplanTodo(item)}>
				<CalendarOff class="size-4" />
				{m.tomorrow_row_move_to_backlog()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'ROUTINE' && onSkipRoutine}
			<ContextMenu.Item onclick={() => onSkipRoutine(item)}>
				<FastForward class="size-4" />
				{m.tomorrow_row_skip_tomorrow()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if detailHref}
			<ContextMenu.Separator />
			<ContextMenu.Item onclick={() => goto(detailHref!)}>
				<ExternalLink class="size-4" />
				{m.tomorrow_row_open_details()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="list.open" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'PLAN' && onDeletePlanItem}
			<ContextMenu.Separator />
			<ContextMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
				<Trash2 class="size-4" />
				{m.common_delete()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="tomorrow.removeOrUnplan" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
		{/if}
	</ContextMenu.Content>
</ContextMenu.Root>
