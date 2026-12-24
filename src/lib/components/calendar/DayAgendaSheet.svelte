<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import Clock from '@lucide/svelte/icons/clock';
	import Moon from '@lucide/svelte/icons/moon';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CalendarOff from '@lucide/svelte/icons/calendar-off';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { createModalKeymap, shortcutChords } from '#lib/shortcuts/dialog.js';
	import { addMinutesToHm } from '#lib/utils/date.js';
	import { formatDuration, formatMinutes } from '#lib/utils/duration.js';
	import { getFocusMeta } from '#lib/utils/focus.js';
	import { formatLocalizedDate } from '#lib/utils/i18n.js';
	import type { CalendarDayView } from '#lib/server/services/calendar.service.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import {
		buildFilteredDayItems,
		CAPACITY_BADGE_META,
		type UnifiedCalendarItem
	} from './calendar-layout.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		day: CalendarDayView | null;
		todayStr: string;
		tomorrowStr: string;
		backlogTodos: ActivityTodoView[];
		onAddPlan: (dateStr: string) => void;
		onPlanBacklogTodo: (todo: ActivityTodoView, dateStr: string) => void;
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
		open = $bindable(),
		day,
		todayStr,
		tomorrowStr,
		backlogTodos,
		onAddPlan,
		onPlanBacklogTodo,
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

	let selectedBacklogId = $state('');
	let selectedUid = $state<string | null>(null);
	let lastSelectedIdx = -1;
	let lastDayDate = $state<string | null>(null);
	let sheetContentEl = $state<HTMLElement | null>(null);

	let formattedDate = $derived.by(() => {
		if (!day) return '';
		return formatLocalizedDate(day.date, {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			year: 'numeric'
		});
	});

	let daySections = $derived.by(() => {
		if (!day) return { scheduled: [], anytime: [] };
		return buildFilteredDayItems(day, {
			searchQuery: '',
			selectedType: 'all',
			selectedCategoryId: 'all',
			showRoutines: true
		});
	});

	let sheetItems = $derived([...daySections.scheduled, ...daySections.anytime]);
	let selectedItem = $derived(
		selectedUid ? (sheetItems.find((i) => i.uid === selectedUid) ?? null) : null
	);

	$effect(() => {
		const nextDate = open && day ? day.date : null;
		if (nextDate !== lastDayDate) {
			lastDayDate = nextDate;
			selectedUid = null;
			lastSelectedIdx = -1;
		}
	});

	$effect(() => {
		if (!open || selectedUid === null) {
			lastSelectedIdx = -1;
			return;
		}
		const idx = sheetItems.findIndex((i) => i.uid === selectedUid);
		if (idx >= 0) {
			lastSelectedIdx = idx;
		} else if (sheetItems.length > 0 && lastSelectedIdx >= 0) {
			const clamped = Math.min(lastSelectedIdx, sheetItems.length - 1);
			lastSelectedIdx = clamped;
			selectedUid = sheetItems[clamped].uid;
		} else {
			lastSelectedIdx = -1;
			selectedUid = null;
		}
	});

	function moveSheetSelection(delta: -1 | 1) {
		if (sheetItems.length === 0) return;
		const idx = selectedUid ? sheetItems.findIndex((i) => i.uid === selectedUid) : -1;
		const nextIdx =
			idx < 0
				? delta > 0
					? 0
					: sheetItems.length - 1
				: Math.max(0, Math.min(sheetItems.length - 1, idx + delta));
		const nextUid = sheetItems[nextIdx].uid;
		selectedUid = nextUid;
		queueMicrotask(() => {
			const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(nextUid) : nextUid;
			sheetContentEl
				?.querySelector<HTMLElement>(`[data-sheet-row="${escaped}"]`)
				?.scrollIntoView({ block: 'nearest' });
		});
	}

	function openSelectedSheetItem() {
		if (!selectedItem) return;
		if (selectedItem.kind === 'WORK_BLOCK' || selectedItem.kind === 'EVENT') {
			onEditPlanItem(selectedItem);
		} else if (hasDetailLink(selectedItem)) {
			onOpenDetails(selectedItem);
		}
	}

	function removeOrSkipSelectedItem() {
		if (!selectedItem) return;
		if (selectedItem.kind === 'TODO') {
			onUnplanTodo(selectedItem);
		} else if (selectedItem.kind === 'ROUTINE' && !selectedItem.completed) {
			onSkipRoutine(selectedItem);
		} else if (selectedItem.kind === 'WORK_BLOCK' || selectedItem.kind === 'EVENT') {
			onDeletePlanItem(selectedItem);
		}
	}

	const handleSheetKeydown = createModalKeymap(
		[
			{ keys: shortcutChords('page.create'), run: () => day && onAddPlan(day.date) },
			{ keys: shortcutChords('list.next'), run: () => moveSheetSelection(1), allowRepeat: true },
			{ keys: shortcutChords('list.prev'), run: () => moveSheetSelection(-1), allowRepeat: true },
			{
				keys: shortcutChords('list.open'),
				when: () => selectedItem !== null,
				run: openSelectedSheetItem
			},
			{
				keys: shortcutChords('workspace.edit'),
				when: () => selectedItem?.kind === 'WORK_BLOCK' || selectedItem?.kind === 'EVENT',
				run: () => selectedItem && onEditPlanItem(selectedItem)
			},
			{
				keys: shortcutChords('tomorrow.changeTime'),
				when: () => selectedItem !== null,
				run: () => selectedItem && onChangeTime(selectedItem)
			},
			{
				keys: shortcutChords('tomorrow.editDuration'),
				when: () => selectedItem !== null,
				run: () => selectedItem && onEditDuration(selectedItem)
			},
			{
				keys: shortcutChords('tomorrow.moveDate'),
				when: () => Boolean(selectedItem?.canRescheduleDate),
				run: () => selectedItem && onMoveToDate(selectedItem)
			},
			{
				keys: shortcutChords('tomorrow.pushNextDay'),
				when: () => Boolean(selectedItem?.canRescheduleDate),
				run: () => selectedItem && onPushPlusOne(selectedItem)
			},
			{
				keys: shortcutChords('tomorrow.removeOrUnplan'),
				when: () => selectedItem !== null,
				run: removeOrSkipSelectedItem
			}
		],
		{ when: () => Boolean(day), ignoreNestedDialogs: true }
	);

	let backlogOptions = $derived<ComboboxOption[]>(
		backlogTodos.map((t) => ({
			value: t.id,
			label: `${t.title} (${t.activityName})`,
			keywords: [t.activityName, t.categoryName ?? '']
		}))
	);

	function handlePlanSelectedBacklog() {
		if (!day || !selectedBacklogId) return;
		const todo = backlogTodos.find((t) => t.id === selectedBacklogId);
		if (!todo) return;
		onPlanBacklogTodo(todo, day.date);
		selectedBacklogId = '';
	}

	function hasDetailLink(item: UnifiedCalendarItem): boolean {
		return item.kind === 'ROUTINE' || item.kind === 'TODO' || Boolean(item.activityId);
	}
</script>

{#snippet agendaRow(item: UnifiedCalendarItem, showTime: boolean)}
	{@const focus = getFocusMeta(item.focusLevel)}
	{@const endTime = addMinutesToHm(item.time, item.durationMinutes)}
	<ContextMenu.Root>
		<ContextMenu.Trigger>
			{#snippet child({ props })}
				<div
					{...props}
					data-sheet-row={item.uid}
					data-selected={selectedUid === item.uid ? 'true' : undefined}
					onclick={() => (selectedUid = item.uid)}
					class="-mx-2 flex items-start justify-between gap-2.5 px-2 py-2.5 transition-colors {SHORTCUT_ROW_CLASS}"
				>
					<div class="flex min-w-0 flex-1 items-start gap-2.5">
						{#if showTime}
							<button
								type="button"
								onclick={() => onChangeTime(item)}
								title={endTime ? `${item.time}–${endTime}` : m.calendar_change_time()}
								class="mt-0.5 w-11 shrink-0 text-left leading-tight text-muted-foreground tabular-nums hover:text-foreground hover:underline"
							>
								<span class="block text-xs font-medium">{item.time}</span>
								{#if endTime}
									<span class="block text-xs opacity-70">{endTime}</span>
								{/if}
							</button>
						{/if}

						<span class="mt-2 size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
						></span>

						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-1.5">
								<span
									class="text-sm font-medium {item.completed
										? 'text-muted-foreground line-through'
										: ''}"
								>
									{item.title}
								</span>

								{#if item.kind === 'WORK_BLOCK'}
									<Badge
										variant="outline"
										class="h-5 border-blue-500/30 bg-blue-500/10 px-1.5 text-xs font-medium text-blue-700 dark:text-blue-300"
									>
										{m.calendar_type_work_target()}
									</Badge>
								{:else if item.kind === 'TODO' && item.activityName}
									<Badge
										variant="outline"
										class="h-5 border-blue-500/30 bg-blue-500/10 px-1.5 text-xs font-medium text-blue-700 dark:text-blue-300"
									>
										{item.activityName}
									</Badge>
								{:else if item.kind === 'ROUTINE'}
									<Badge variant="outline" class="h-5 px-1.5 text-xs font-normal">
										{item.rawRoutine?.sessionGroup ?? m.active_sessions_routine_badge()}
									</Badge>
								{:else if item.kind === 'EVENT'}
									<Badge
										variant="outline"
										class="h-5 border-violet-500/30 bg-violet-500/10 px-1.5 text-xs font-medium text-violet-700 dark:text-violet-300"
									>
										{m.calendar_type_event()}
									</Badge>
								{/if}
							</div>

							<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
								{#if item.categoryName}
									<span class="inline-flex items-center gap-1">
										<CategoryIcon icon={item.categoryIcon} class="size-3 opacity-80" />
										{item.categoryName}
									</span>
								{/if}
								<button
									type="button"
									onclick={() => onEditDuration(item)}
									class="inline-flex items-center gap-1 rounded px-1 py-0.5 tabular-nums transition-colors hover:bg-muted hover:text-foreground"
								>
									<Clock class="size-3" />
									{item.durationMinutes
										? `~${item.durationMinutes}m`
										: m.tomorrow_row_add_duration()}
								</button>
								{#if item.isOverdue}
									<span class="font-medium text-amber-600 dark:text-amber-400">
										{m.today_agenda_overdue()}
									</span>
								{/if}
							</div>
						</div>
					</div>

					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon-sm"
									class="shrink-0 text-muted-foreground"
									aria-label={m.common_actions()}
								>
									<MoreHorizontal class="size-4" />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							{#if item.kind === 'WORK_BLOCK' || item.kind === 'EVENT'}
								<DropdownMenu.Item onclick={() => onEditPlanItem(item)}>
									<Pencil class="size-4" />
									{m.common_edit()}
								</DropdownMenu.Item>
							{/if}
							<DropdownMenu.Item onclick={() => onChangeTime(item)}>
								<Clock class="size-4" />
								{item.time ? m.calendar_change_time() : m.calendar_set_time()}
							</DropdownMenu.Item>
							<DropdownMenu.Item onclick={() => onEditDuration(item)}>
								<SlidersHorizontal class="size-4" />
								{m.calendar_edit_duration()}
							</DropdownMenu.Item>
							{#if item.canRescheduleDate}
								<DropdownMenu.Separator />
								<DropdownMenu.Item onclick={() => onPushPlusOne(item)}>
									<CalendarArrowUp class="size-4" />
									{m.calendar_push_next_day()}
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => onMoveToDate(item)}>
									<CalendarDays class="size-4" />
									{m.calendar_move_to_date()}
								</DropdownMenu.Item>
							{/if}
							{#if item.kind === 'TODO'}
								<DropdownMenu.Item onclick={() => onUnplanTodo(item)}>
									<CalendarOff class="size-4" />
									{m.calendar_unplan_todo()}
								</DropdownMenu.Item>
							{/if}
							{#if item.kind === 'ROUTINE' && !item.completed}
								<DropdownMenu.Item onclick={() => onSkipRoutine(item)}>
									<FastForward class="size-4" />
									{m.calendar_skip_occurrence()}
								</DropdownMenu.Item>
							{/if}
							{#if hasDetailLink(item)}
								<DropdownMenu.Separator />
								<DropdownMenu.Item onclick={() => onOpenDetails(item)}>
									<ExternalLink class="size-4" />
									{m.common_open_details()}
								</DropdownMenu.Item>
							{/if}
							{#if item.kind === 'WORK_BLOCK' || item.kind === 'EVENT'}
								<DropdownMenu.Separator />
								<DropdownMenu.Item variant="destructive" onclick={() => onDeletePlanItem(item)}>
									<Trash2 class="size-4" />
									{m.common_delete()}
								</DropdownMenu.Item>
							{/if}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			{/snippet}
		</ContextMenu.Trigger>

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
	</ContextMenu.Root>
{/snippet}

<Sheet.Root bind:open>
	<Sheet.Content
		bind:ref={sheetContentEl}
		tabindex={-1}
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			sheetContentEl?.focus();
		}}
		onkeydown={handleSheetKeydown}
		side="right"
		class="flex w-full flex-col overflow-y-auto sm:max-w-lg"
	>
		{#if day}
			{@const capMeta = CAPACITY_BADGE_META[day.capacityStatus]}
			<Sheet.Header class="border-b pr-14">
				<div class="flex items-start justify-between gap-3">
					<div class="min-w-0 space-y-1.5">
						<Sheet.Title class="text-lg">{formattedDate}</Sheet.Title>
						<div class="flex flex-wrap items-center gap-1.5">
							<Badge variant="outline" class="h-5 px-2 text-xs font-medium {capMeta.badgeClass}">
								{capMeta.label} · {formatMinutes(day.plannedTotalMinutes)}
							</Badge>
							{#if day.sleepMinutes}
								<Badge variant="outline" class="h-5 gap-1 px-2 text-xs font-normal tabular-nums">
									<Moon class="size-3 text-indigo-500" />
									{formatDuration(day.sleepMinutes * 60)}
								</Badge>
							{/if}
							{#if day.date === todayStr}
								<Button href="/" variant="ghost" size="xs" class="h-5 px-1.5 text-xs">
									{m.calendar_open_today()}
									<ArrowUpRight class="size-3" />
								</Button>
							{:else if day.date === tomorrowStr}
								<Button href="/tomorrow" variant="ghost" size="xs" class="h-5 px-1.5 text-xs">
									{m.calendar_open_tomorrow()}
									<ArrowUpRight class="size-3" />
								</Button>
							{/if}
						</div>
					</div>
					<Button size="sm" class="shrink-0" onclick={() => onAddPlan(day.date)}>
						<Plus class="size-4" />
						{m.common_add()}
						<ShortcutHint
							id="page.create"
							variant="kbd"
							class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
						/>
					</Button>
				</div>
			</Sheet.Header>

			<div class="flex-1 space-y-5 px-6 py-5">
				<!-- Day Load Summary -->
				<div class="space-y-1.5">
					<div class="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
						<span>
							{m.calendar_sheet_planned_summary({
								planned: formatMinutes(day.plannedTotalMinutes),
								capacity: formatMinutes(day.wakingCapacityMinutes),
								percent: String(day.utilizationPercent)
							})}
						</span>
						{#if day.trackedSeconds > 0}
							<span class="font-medium text-blue-600 dark:text-blue-400">
								{m.calendar_sheet_tracked({
									duration: formatDuration(day.trackedSeconds, { showSeconds: false })
								})}
							</span>
						{/if}
					</div>
					<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted">
						<div
							class="h-full rounded-full bg-primary transition-all"
							style="width: {Math.min(100, day.utilizationPercent)}%"
						></div>
					</div>
				</div>

				<!-- Unified Scheduled & Anytime Agenda -->
				{#if daySections.scheduled.length === 0 && daySections.anytime.length === 0}
					<p class="py-4 text-center text-sm text-muted-foreground">{m.calendar_empty_day()}</p>
				{:else}
					{#if daySections.scheduled.length > 0}
						<section class="space-y-1.5">
							<h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
								{m.calendar_scheduled()} ({daySections.scheduled.length})
							</h3>
							<div class="divide-y border-y">
								{#each daySections.scheduled as item (item.uid)}
									{@render agendaRow(item, true)}
								{/each}
							</div>
						</section>
					{/if}

					{#if daySections.anytime.length > 0}
						<section class="space-y-1.5">
							<h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
								{m.calendar_anytime()} ({daySections.anytime.length})
							</h3>
							<div class="divide-y border-y">
								{#each daySections.anytime as item (item.uid)}
									{@render agendaRow(item, false)}
								{/each}
							</div>
						</section>
					{/if}
				{/if}

				<!-- Plan from Backlog -->
				{#if backlogTodos.length > 0 && day.date >= todayStr}
					<Separator />
					<section class="space-y-2">
						<h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
							{m.calendar_plan_from_backlog()}
						</h3>
						<div class="flex items-center gap-2">
							<Combobox
								bind:value={selectedBacklogId}
								options={backlogOptions}
								placeholder={m.calendar_backlog_placeholder()}
								searchPlaceholder={m.calendar_search_todos()}
								class="flex-1"
							/>
							<Button
								size="sm"
								variant="outline"
								disabled={!selectedBacklogId}
								onclick={handlePlanSelectedBacklog}
							>
								<Plus class="size-3.5" />
								{m.calendar_backlog_plan_btn()}
							</Button>
						</div>
					</section>
				{/if}

				<!-- Tracked Sessions -->
				{#if day.trackedSessions.length > 0}
					<Separator />
					<section class="space-y-2">
						<h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
							{m.calendar_tracked_sessions()} ({day.trackedSessions.length})
						</h3>
						<div class="divide-y border-y">
							{#each day.trackedSessions as s (s.id)}
								<a
									href={s.activityId ? `/activities/${s.activityId}` : '#'}
									class="flex items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30"
								>
									<div class="flex min-w-0 items-center gap-2">
										<CategoryIcon
											icon={s.categoryIcon}
											class="size-3.5 shrink-0 text-muted-foreground"
										/>
										<span class="truncate font-medium">{s.activityName}</span>
										<span class="text-xs text-muted-foreground tabular-nums">
											{s.startTimeLabel}
										</span>
									</div>
									<span class="shrink-0 font-medium tabular-nums">
										{formatDuration(s.durationSeconds)}
									</span>
								</a>
							{/each}
						</div>
					</section>
				{/if}
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
