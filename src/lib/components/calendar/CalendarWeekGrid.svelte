<script lang="ts">
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import ListTodo from '@lucide/svelte/icons/list-todo';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import Clock from '@lucide/svelte/icons/clock';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CalendarOff from '@lucide/svelte/icons/calendar-off';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Pencil from '@lucide/svelte/icons/pencil';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { formatMinutes } from '#lib/utils/duration.js';
	import { getFocusMeta } from '#lib/utils/focus.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import type { CalendarDayView } from '#lib/server/services/calendar.service.js';
	import {
		buildFilteredDayItems,
		buildWeekHourSlots,
		CAPACITY_BADGE_META,
		layoutWeekDayBlocks,
		type CalendarFilters,
		type UnifiedCalendarItem
	} from './calendar-layout.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		days: CalendarDayView[];
		wakeTime: string;
		bedTime: string;
		filters: CalendarFilters;
		onSelectDay: (day: CalendarDayView) => void;
		onAddForDate: (
			dateStr: string,
			startTime?: string,
			mode?: 'WORK_BLOCK' | 'TODO' | 'EVENT'
		) => void;
		onEditPlanItem: (item: UnifiedCalendarItem) => void;
		onChangeTime: (item: UnifiedCalendarItem) => void;
		onEditDuration: (item: UnifiedCalendarItem) => void;
		onMoveToDate: (item: UnifiedCalendarItem) => void;
		onPushPlusOne: (item: UnifiedCalendarItem) => void;
		onUnplanTodo: (item: UnifiedCalendarItem) => void;
		onSkipRoutine: (item: UnifiedCalendarItem) => void;
		onDeletePlanItem: (item: UnifiedCalendarItem) => void;
		onOpenDetails: (item: UnifiedCalendarItem) => void;
	}

	let {
		days,
		wakeTime,
		bedTime,
		filters,
		onSelectDay,
		onAddForDate,
		onEditPlanItem,
		onChangeTime,
		onEditDuration,
		onMoveToDate,
		onPushPlusOne,
		onUnplanTodo,
		onSkipRoutine,
		onDeletePlanItem,
		onOpenDetails
	}: Props = $props();

	const HOUR_HEIGHT = 44;

	const DAY_NAMES = [
		() => m.calendar_day_mon(),
		() => m.calendar_day_tue(),
		() => m.calendar_day_wed(),
		() => m.calendar_day_thu(),
		() => m.calendar_day_fri(),
		() => m.calendar_day_sat(),
		() => m.calendar_day_sun()
	];

	let filteredDays = $derived(
		days.map((day) => ({
			day,
			...buildFilteredDayItems(day, filters)
		}))
	);

	let timeline = $derived(
		buildWeekHourSlots(
			wakeTime,
			bedTime,
			filteredDays.flatMap((entry) => entry.scheduled)
		)
	);
	let gridHeightPx = $derived(timeline.hours.length * HOUR_HEIGHT);

	let dayEntries = $derived(
		filteredDays.map(({ day, scheduled, anytime }) => {
			const positioned = layoutWeekDayBlocks(
				scheduled,
				timeline.startMinute,
				timeline.totalMinutes,
				HOUR_HEIGHT
			);
			return { day, anytime, positioned };
		})
	);

	let hasAnyAnytime = $derived(dayEntries.some((entry) => entry.anytime.length > 0));

	let nowTopPx = $derived.by(() => {
		const now = new Date(liveClock.nowMs);
		const nowMin = now.getHours() * 60 + now.getMinutes();
		let offset = nowMin - timeline.startMinute;
		if (offset < 0) offset += 1440;
		if (offset < 0 || offset > timeline.totalMinutes) return null;
		return (offset / 60) * HOUR_HEIGHT;
	});

	function blockClass(item: UnifiedCalendarItem): string {
		if (item.completed) {
			return 'border-border/60 bg-muted/50 text-muted-foreground opacity-70';
		}
		if (item.isOverdue) {
			return 'border-amber-500/45 bg-amber-500/12 text-foreground';
		}
		if (item.kind === 'EVENT') {
			return 'border-violet-500/35 bg-violet-500/12 text-foreground';
		}
		if (item.kind === 'ROUTINE') {
			return 'border-emerald-500/30 bg-emerald-500/10 text-foreground';
		}
		return 'border-blue-500/35 bg-blue-500/12 text-foreground';
	}

	function hasDetailLink(item: UnifiedCalendarItem): boolean {
		return item.kind === 'ROUTINE' || item.kind === 'TODO' || Boolean(item.activityId);
	}
</script>

{#snippet itemContextMenu(item: UnifiedCalendarItem)}
	<ContextMenu.Content>
		{#if item.kind === 'WORK_BLOCK' || item.kind === 'EVENT'}
			<ContextMenu.Item onclick={() => onEditPlanItem(item)}>
				<Pencil class="size-4" />
				{m.common_edit()}
			</ContextMenu.Item>
		{/if}
		<ContextMenu.Item onclick={() => onChangeTime(item)}>
			<Clock class="size-4" />
			{item.time ? m.calendar_change_time() : m.calendar_set_time()}
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => onEditDuration(item)}>
			<SlidersHorizontal class="size-4" />
			{m.calendar_edit_duration()}
		</ContextMenu.Item>
		{#if item.canRescheduleDate}
			<ContextMenu.Separator />
			<ContextMenu.Item onclick={() => onPushPlusOne(item)}>
				<CalendarArrowUp class="size-4" />
				{m.calendar_push_next_day()}
			</ContextMenu.Item>
			<ContextMenu.Item onclick={() => onMoveToDate(item)}>
				<CalendarDays class="size-4" />
				{m.calendar_move_to_date()}
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'TODO'}
			<ContextMenu.Item onclick={() => onUnplanTodo(item)}>
				<CalendarOff class="size-4" />
				{m.calendar_unplan_todo()}
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'ROUTINE' && !item.completed}
			<ContextMenu.Item onclick={() => onSkipRoutine(item)}>
				<FastForward class="size-4" />
				{m.calendar_skip_occurrence()}
			</ContextMenu.Item>
		{/if}
		{#if hasDetailLink(item)}
			<ContextMenu.Separator />
			<ContextMenu.Item onclick={() => onOpenDetails(item)}>
				<ExternalLink class="size-4" />
				{m.common_open_details()}
			</ContextMenu.Item>
		{/if}
		{#if item.kind === 'WORK_BLOCK' || item.kind === 'EVENT'}
			<ContextMenu.Separator />
			<ContextMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
				<Trash2 class="size-4" />
				{m.common_delete()}
			</ContextMenu.Item>
		{/if}
	</ContextMenu.Content>
{/snippet}

<Card.Root class="gap-0 overflow-hidden py-0">
	<div class="overflow-x-auto">
		<div class="min-w-[820px]">
			<!-- 1. Day Column Headers -->
			<div class="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b bg-muted/30">
				<div class="border-r"></div>
				{#each dayEntries as { day }, idx (day.date)}
					{@const capMeta = CAPACITY_BADGE_META[day.capacityStatus]}
					<ContextMenu.Root>
						<ContextMenu.Trigger>
							{#snippet child({ props })}
								<button
									{...props}
									type="button"
									onclick={() => onSelectDay(day)}
									class="flex items-center justify-between border-r px-2 py-2 text-left transition-colors last:border-r-0 hover:bg-muted/40 {day.isToday
										? 'bg-primary/[0.04]'
										: ''}"
								>
									<div class="flex items-center gap-1.5">
										<span class="text-xs font-medium text-muted-foreground uppercase">
											{DAY_NAMES[idx]()}
										</span>
										<span
											class="inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums {day.isToday
												? 'bg-primary text-primary-foreground'
												: ''}"
										>
											{day.dayOfMonth}
										</span>
									</div>

									{#if day.plannedTotalMinutes > 0}
										<span
											class="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums"
											title={m.calendar_day_planned_tooltip({
												status: capMeta.label,
												duration: formatMinutes(day.plannedTotalMinutes)
											})}
										>
											<span class="size-1.5 rounded-full {capMeta.dotClass}"></span>
											{formatMinutes(day.plannedTotalMinutes)}
										</span>
									{/if}
								</button>
							{/snippet}
						</ContextMenu.Trigger>
						<ContextMenu.Content>
							<ContextMenu.Item onclick={() => onAddForDate(day.date, '', 'WORK_BLOCK')}>
								<Briefcase class="size-4" />
								{m.calendar_new_type({ type: m.calendar_type_work_target() })}
								<ContextMenu.Shortcut>
									<ShortcutHint id="page.create" variant="menu" />
								</ContextMenu.Shortcut>
							</ContextMenu.Item>
							<ContextMenu.Item onclick={() => onAddForDate(day.date, '', 'TODO')}>
								<ListTodo class="size-4" />
								{m.calendar_new_type({ type: m.calendar_type_todo() })}
							</ContextMenu.Item>
							<ContextMenu.Item onclick={() => onAddForDate(day.date, '', 'EVENT')}>
								<CalendarClock class="size-4" />
								{m.calendar_new_type({ type: m.calendar_type_event() })}
							</ContextMenu.Item>
							<ContextMenu.Separator />
							<ContextMenu.Item onclick={() => onSelectDay(day)}>
								<PanelRightOpen class="size-4" />
								{m.calendar_open_day_agenda()}
							</ContextMenu.Item>
						</ContextMenu.Content>
					</ContextMenu.Root>
				{/each}
			</div>

			<!-- 2. Anytime / Untimed Strip (Apple Calendar "All-day" row) -->
			{#if hasAnyAnytime}
				<div class="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b bg-muted/10">
					<div
						class="flex items-start justify-end border-r px-1.5 py-2 text-xs text-muted-foreground"
					>
						{m.calendar_anytime()}
					</div>
					{#each dayEntries as { day, anytime } (day.date)}
						<div
							class="flex flex-col gap-1 border-r p-1.5 last:border-r-0 {day.isToday
								? 'bg-primary/[0.02]'
								: ''}"
						>
							{#each anytime as item (item.uid)}
								{@const focus = getFocusMeta(item.focusLevel)}
								<ContextMenu.Root>
									<ContextMenu.Trigger>
										{#snippet child({ props })}
											<button
												{...props}
												type="button"
												onclick={() => onSelectDay(day)}
												class="flex w-full items-center gap-1.5 rounded border px-1.5 py-0.5 text-left text-xs transition-colors hover:brightness-95 {blockClass(
													item
												)}"
												title={item.title}
											>
												<span class="size-1.5 shrink-0 rounded-full {focus.dotClass}"></span>
												<span class="truncate font-medium {item.completed ? 'line-through' : ''}">
													{item.title}
												</span>
											</button>
										{/snippet}
									</ContextMenu.Trigger>
									{@render itemContextMenu(item)}
								</ContextMenu.Root>
							{/each}
						</div>
					{/each}
				</div>
			{/if}

			<!-- 3. Hourly Time-Grid (Apple Calendar style with proportional blocks & free slots) -->
			<div class="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]">
				<!-- Left Hour Axis -->
				<div class="relative border-r bg-muted/15" style="height: {gridHeightPx}px">
					{#each timeline.hours as hr (hr.index)}
						<div
							class="flex items-start justify-end pr-2 text-xs text-muted-foreground tabular-nums"
							style="height: {HOUR_HEIGHT}px"
						>
							<span class="-mt-2 select-none">{hr.label}</span>
						</div>
					{/each}
				</div>

				<!-- 7 Day Columns -->
				{#each dayEntries as { day, positioned } (day.date)}
					<div
						class="relative border-r last:border-r-0 {day.isToday ? 'bg-primary/[0.02]' : ''}"
						style="height: {gridHeightPx}px"
					>
						<!-- Clickable Empty Hour Slots -->
						{#each timeline.hours as hr (hr.index)}
							<ContextMenu.Root>
								<ContextMenu.Trigger>
									{#snippet child({ props })}
										<button
											{...props}
											type="button"
											onclick={() => onAddForDate(day.date, hr.label)}
											title={m.calendar_add_item_at({ date: day.date, time: hr.label })}
											aria-label={m.calendar_add_item_at({ date: day.date, time: hr.label })}
											class="block w-full border-b border-border/45 transition-colors hover:bg-muted/35"
											style="height: {HOUR_HEIGHT}px"
										></button>
									{/snippet}
								</ContextMenu.Trigger>
								<ContextMenu.Content>
									<ContextMenu.Item onclick={() => onAddForDate(day.date, hr.label, 'WORK_BLOCK')}>
										<Briefcase class="size-4" />
										{m.calendar_new_type_at({
											type: m.calendar_type_work_target(),
											time: hr.label
										})}
									</ContextMenu.Item>
									<ContextMenu.Item onclick={() => onAddForDate(day.date, hr.label, 'TODO')}>
										<ListTodo class="size-4" />
										{m.calendar_new_type_at({ type: m.calendar_type_todo(), time: hr.label })}
									</ContextMenu.Item>
									<ContextMenu.Item onclick={() => onAddForDate(day.date, hr.label, 'EVENT')}>
										<CalendarClock class="size-4" />
										{m.calendar_new_type_at({ type: m.calendar_type_event(), time: hr.label })}
									</ContextMenu.Item>
									<ContextMenu.Separator />
									<ContextMenu.Item onclick={() => onSelectDay(day)}>
										<PanelRightOpen class="size-4" />
										{m.calendar_open_day_agenda()}
									</ContextMenu.Item>
								</ContextMenu.Content>
							</ContextMenu.Root>
						{/each}

						<!-- Current Time Indicator on Today -->
						{#if day.isToday && nowTopPx !== null}
							<div
								class="pointer-events-none absolute right-0 left-0 z-20 flex items-center"
								style="top: {nowTopPx}px"
							>
								<span class="-ml-1 size-2 rounded-full bg-destructive"></span>
								<div class="h-px flex-1 bg-destructive"></div>
							</div>
						{/if}

						<!-- Positioned Time Blocks -->
						{#each positioned as block (block.item.uid)}
							{@const item = block.item}
							{@const focus = getFocusMeta(item.focusLevel)}
							{@const endTime = addMinutesToHm(item.time, item.durationMinutes)}
							{@const widthPct = 100 / block.totalCols}
							{@const leftPct = block.col * widthPct}
							<ContextMenu.Root>
								<ContextMenu.Trigger>
									{#snippet child({ props })}
										<button
											{...props}
											type="button"
											onclick={(e) => {
												e.stopPropagation();
												if (item.kind === 'WORK_BLOCK' || item.kind === 'EVENT') {
													onEditPlanItem(item);
												} else {
													onSelectDay(day);
												}
											}}
											style="top: {block.topPx}px; height: {block.heightPx}px; left: calc({leftPct}% + 2px); width: calc({widthPct}% - 4px);"
											class="absolute z-10 flex flex-col justify-start overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs transition-colors hover:brightness-95 {blockClass(
												item
											)}"
											title={endTime
												? `${item.time}–${endTime} ${item.title}`
												: `${item.time} ${item.title}`}
										>
											<div class="flex items-center gap-1 truncate leading-tight">
												<span class="size-1.5 shrink-0 rounded-full {focus.dotClass}"></span>
												<span class="shrink-0 font-medium tabular-nums opacity-80">
													{item.time}{#if endTime && block.heightPx >= 36}–{endTime}{/if}
												</span>
												{#if block.heightPx < 36}
													<span class="truncate font-medium {item.completed ? 'line-through' : ''}">
														{item.title}
													</span>
												{/if}
											</div>
											{#if block.heightPx >= 36}
												<p
													class="truncate leading-tight font-medium {item.completed
														? 'line-through'
														: ''}"
												>
													{item.title}
												</p>
											{/if}
										</button>
									{/snippet}
								</ContextMenu.Trigger>
								{@render itemContextMenu(item)}
							</ContextMenu.Root>
						{/each}
					</div>
				{/each}
			</div>
		</div>
	</div>
</Card.Root>
