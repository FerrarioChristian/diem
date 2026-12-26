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
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import type { CalendarDayView } from '#lib/server/services/calendar.service.js';
	import {
		buildFilteredDayItems,
		buildWeekHourSlots,
		CAPACITY_BADGE_META,
		computeDraggedTimeSlot,
		computeResizedDuration,
		layoutWeekDayBlocks,
		parseHmToMinutes,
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
		onDropBlock: (item: UnifiedCalendarItem, targetDate: string, targetTime: string) => void;
		onResizeBlock: (item: UnifiedCalendarItem, durationMinutes: number) => void;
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
		onOpenDetails,
		onDropBlock,
		onResizeBlock
	}: Props = $props();

	const HOUR_HEIGHT = 44;
	const DRAG_THRESHOLD_PX = 5;

	type DragInteraction =
		| {
				kind: 'move';
				item: UnifiedCalendarItem;
				grabOffsetY: number;
				startClientX: number;
				startClientY: number;
				active: boolean;
				targetDate: string;
				targetTime: string;
				topPx: number;
				heightPx: number;
				durationMinutes: number;
		  }
		| {
				kind: 'resize';
				item: UnifiedCalendarItem;
				dayDate: string;
				startOffsetMinutes: number;
				startClientY: number;
				active: boolean;
				durationMinutes: number;
				heightPx: number;
		  };

	let gridContainerEl = $state<HTMLDivElement | null>(null);
	let interaction = $state<DragInteraction | null>(null);
	let suppressNextClick = false;

	function canDragItem(item: UnifiedCalendarItem): boolean {
		return !item.completed;
	}

	function canResizeItem(item: UnifiedCalendarItem): boolean {
		return !item.completed && item.time !== null;
	}

	function resolveDayColumnAtX(
		clientX: number,
		fallbackDate: string
	): { date: string; rect: DOMRect } | null {
		if (!gridContainerEl) return null;
		const cols = gridContainerEl.querySelectorAll<HTMLElement>('[data-week-day-col]');
		let fallbackMatch: { date: string; rect: DOMRect } | null = null;
		for (const col of cols) {
			const date = col.dataset.weekDayCol;
			if (!date) continue;
			const rect = col.getBoundingClientRect();
			if (date === fallbackDate) {
				fallbackMatch = { date, rect };
			}
			if (clientX >= rect.left && clientX <= rect.right) {
				return { date, rect };
			}
		}
		return fallbackMatch;
	}

	function getDayColumnRect(dateStr: string): DOMRect | null {
		if (!gridContainerEl) return null;
		const col = gridContainerEl.querySelector<HTMLElement>(`[data-week-day-col="${dateStr}"]`);
		return col ? col.getBoundingClientRect() : null;
	}

	function computeItemStartOffset(timeHm: string): number {
		const raw = parseHmToMinutes(timeHm, timeline.startMinute);
		let offset = raw - timeline.startMinute;
		if (offset < 0) offset += 1440;
		return offset;
	}

	function beginMoveDrag(
		e: PointerEvent,
		item: UnifiedCalendarItem,
		blockTopPx: number | null,
		blockHeightPx: number | null
	) {
		if (e.button !== 0 || !canDragItem(item)) return;
		const targetEl = e.currentTarget as HTMLElement;
		const rect = targetEl.getBoundingClientRect();
		const dur = Math.max(15, item.durationMinutes ?? 30);
		const grabOffsetY =
			blockTopPx !== null ? Math.max(0, Math.min(rect.height, e.clientY - rect.top)) : 12;

		interaction = {
			kind: 'move',
			item,
			grabOffsetY,
			startClientX: e.clientX,
			startClientY: e.clientY,
			active: false,
			targetDate: item.date,
			targetTime: item.time ?? timeline.hours[0]?.label ?? '09:00',
			topPx: blockTopPx ?? 0,
			heightPx: blockHeightPx ?? Math.max(22, (dur / 60) * HOUR_HEIGHT - 2),
			durationMinutes: dur
		};
	}

	function beginResizeDrag(e: PointerEvent, item: UnifiedCalendarItem, blockHeightPx: number) {
		if (e.button !== 0 || !canResizeItem(item) || !item.time) return;
		e.stopPropagation();
		e.preventDefault();
		const dur = Math.max(15, item.durationMinutes ?? 30);
		interaction = {
			kind: 'resize',
			item,
			dayDate: item.date,
			startOffsetMinutes: computeItemStartOffset(item.time),
			startClientY: e.clientY,
			active: true,
			durationMinutes: dur,
			heightPx: blockHeightPx
		};
	}

	function handleWindowPointerMove(e: PointerEvent) {
		const cur = interaction;
		if (!cur) return;

		if (cur.kind === 'move') {
			const dx = e.clientX - cur.startClientX;
			const dy = e.clientY - cur.startClientY;
			if (!cur.active && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;

			const col = cur.item.canRescheduleDate
				? resolveDayColumnAtX(e.clientX, cur.targetDate)
				: (() => {
						const rect = getDayColumnRect(cur.item.date);
						return rect ? { date: cur.item.date, rect } : null;
					})();
			if (!col) return;

			const pointerOffsetPx = e.clientY - col.rect.top - cur.grabOffsetY;
			const slot = computeDraggedTimeSlot({
				startMinute: timeline.startMinute,
				totalMinutes: timeline.totalMinutes,
				pointerOffsetPx,
				hourHeightPx: HOUR_HEIGHT,
				durationMinutes: cur.durationMinutes
			});

			interaction = {
				...cur,
				active: true,
				targetDate: col.date,
				targetTime: slot.timeHm,
				topPx: slot.topPx,
				heightPx: slot.heightPx
			};
			return;
		}

		// Resize interaction
		const rect = getDayColumnRect(cur.dayDate);
		if (!rect) return;
		const pointerOffsetPx = e.clientY - rect.top;
		const maxDur = cur.item.kind === 'ROUTINE' ? 360 : 720;
		const resized = computeResizedDuration({
			startOffsetMinutes: cur.startOffsetMinutes,
			totalMinutes: timeline.totalMinutes,
			pointerOffsetPx,
			hourHeightPx: HOUR_HEIGHT,
			maxDuration: maxDur
		});

		interaction = {
			...cur,
			durationMinutes: resized.durationMinutes,
			heightPx: resized.heightPx
		};
	}

	function handleWindowPointerUp() {
		const cur = interaction;
		if (!cur) return;
		interaction = null;

		if (!cur.active) return;

		suppressNextClick = true;
		requestAnimationFrame(() => {
			suppressNextClick = false;
		});

		if (cur.kind === 'move') {
			if (cur.targetDate !== cur.item.date || cur.targetTime !== cur.item.time) {
				onDropBlock(cur.item, cur.targetDate, cur.targetTime);
			}
			return;
		}

		const origDur = Math.max(15, cur.item.durationMinutes ?? 30);
		if (cur.durationMinutes !== origDur) {
			onResizeBlock(cur.item, cur.durationMinutes);
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && interaction) {
			e.preventDefault();
			interaction = null;
		}
	}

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

<svelte:window
	onpointermove={handleWindowPointerMove}
	onpointerup={handleWindowPointerUp}
	onpointercancel={() => (interaction = null)}
	onkeydown={handleWindowKeydown}
/>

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
								{@const isBeingDragged =
									interaction?.kind === 'move' &&
									interaction.active &&
									interaction.item.uid === item.uid}
								<ContextMenu.Root>
									<ContextMenu.Trigger>
										{#snippet child({ props })}
											<button
												{...props}
												type="button"
												onpointerdown={(e) => beginMoveDrag(e, item, null, null)}
												onclick={() => {
													if (suppressNextClick) return;
													onSelectDay(day);
												}}
												class="flex w-full items-center gap-1.5 rounded border px-1.5 py-0.5 text-left text-xs transition-colors select-none hover:brightness-95 {canDragItem(
													item
												)
													? 'cursor-grab active:cursor-grabbing'
													: ''} {isBeingDragged ? 'opacity-40' : ''} {blockClass(item)}"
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
			<div
				bind:this={gridContainerEl}
				class="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] {interaction?.active
					? 'select-none'
					: ''}"
			>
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
					{@const isDropTargetCol =
						interaction?.kind === 'move' &&
						interaction.active &&
						interaction.targetDate === day.date}
					<div
						data-week-day-col={day.date}
						class="relative border-r last:border-r-0 {day.isToday
							? 'bg-primary/[0.02]'
							: ''} {isDropTargetCol ? 'bg-primary/[0.04]' : ''}"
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
											onclick={() => {
												if (suppressNextClick) return;
												onAddForDate(day.date, hr.label);
											}}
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
							{@const isBeingMoved =
								interaction?.kind === 'move' &&
								interaction.active &&
								interaction.item.uid === item.uid}
							{@const resizeState =
								interaction?.kind === 'resize' && interaction.item.uid === item.uid
									? interaction
									: null}
							{@const isBeingResized = resizeState !== null}
							{@const displayHeightPx = resizeState ? resizeState.heightPx : block.heightPx}
							{@const displayDuration = resizeState
								? resizeState.durationMinutes
								: item.durationMinutes}
							{@const endTime = addMinutesToHm(item.time, displayDuration)}
							{@const widthPct = 100 / block.totalCols}
							{@const leftPct = block.col * widthPct}
							<ContextMenu.Root>
								<ContextMenu.Trigger>
									{#snippet child({ props })}
										<div
											{...props}
											style="top: {block.topPx}px; height: {displayHeightPx}px; left: calc({leftPct}% + 2px); width: calc({widthPct}% - 4px);"
											class="group/block absolute overflow-hidden rounded-md border text-left text-xs transition-colors select-none {isBeingResized
												? 'z-30 ring-2 ring-primary'
												: 'z-10'} {isBeingMoved
												? 'pointer-events-none opacity-35'
												: 'hover:brightness-95'} {blockClass(item)}"
										>
											<button
												type="button"
												onpointerdown={(e) => beginMoveDrag(e, item, block.topPx, block.heightPx)}
												onclick={(e) => {
													e.stopPropagation();
													if (suppressNextClick) return;
													if (item.kind === 'WORK_BLOCK' || item.kind === 'EVENT') {
														onEditPlanItem(item);
													} else {
														onSelectDay(day);
													}
												}}
												class="flex h-full w-full flex-col justify-start px-1.5 py-0.5 text-left {canDragItem(
													item
												)
													? 'cursor-grab active:cursor-grabbing'
													: ''}"
												title={endTime
													? `${item.time}–${endTime} ${item.title}`
													: `${item.time} ${item.title}`}
											>
												<div class="flex items-center gap-1 truncate leading-tight">
													<span class="size-1.5 shrink-0 rounded-full {focus.dotClass}"></span>
													<span class="shrink-0 font-medium tabular-nums opacity-80">
														{item.time}{#if endTime && displayHeightPx >= 36}–{endTime}{/if}
													</span>
													{#if displayHeightPx < 36}
														<span
															class="truncate font-medium {item.completed ? 'line-through' : ''}"
														>
															{item.title}
														</span>
													{/if}
												</div>
												{#if displayHeightPx >= 36}
													<p
														class="truncate leading-tight font-medium {item.completed
															? 'line-through'
															: ''}"
													>
														{item.title}
													</p>
												{/if}
											</button>

											{#if canResizeItem(item)}
												<div
													role="presentation"
													onpointerdown={(e) => beginResizeDrag(e, item, block.heightPx)}
													class="absolute right-0 bottom-0 left-0 flex h-2 cursor-ns-resize items-end justify-center pb-0.5 opacity-0 transition-opacity group-hover/block:opacity-100 {isBeingResized
														? 'opacity-100'
														: ''}"
													title={m.calendar_resize_hint()}
												>
													<span class="h-0.5 w-6 rounded-full bg-foreground/40"></span>
												</div>
											{/if}
										</div>
									{/snippet}
								</ContextMenu.Trigger>
								{@render itemContextMenu(item)}
							</ContextMenu.Root>
						{/each}

						<!-- Live Ghost Preview while Dragging a Block -->
						{#if isDropTargetCol && interaction?.kind === 'move'}
							{@const ghostEnd = addMinutesToHm(
								interaction.targetTime,
								interaction.durationMinutes
							)}
							{@const ghostFocus = getFocusMeta(interaction.item.focusLevel)}
							<div
								style="top: {interaction.topPx}px; height: {interaction.heightPx}px; left: 2px; right: 2px;"
								class="pointer-events-none absolute z-30 flex flex-col justify-start overflow-hidden rounded-md border border-primary/70 bg-background/95 px-1.5 py-0.5 text-left text-xs shadow-md ring-2 ring-primary/40"
							>
								<div class="flex items-center gap-1 truncate leading-tight">
									<span class="size-1.5 shrink-0 rounded-full {ghostFocus.dotClass}"></span>
									<span class="shrink-0 font-semibold tabular-nums">
										{interaction.targetTime}{#if ghostEnd}–{ghostEnd}{/if}
									</span>
								</div>
								{#if interaction.heightPx >= 34}
									<p class="truncate leading-tight font-medium">
										{interaction.item.title}
									</p>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>
</Card.Root>
