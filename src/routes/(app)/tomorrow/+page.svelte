<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import ListRestart from '@lucide/svelte/icons/list-restart';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import FilterBar from '#lib/components/shared/FilterBar.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import TimePromptDialog from '#lib/components/shared/TimePromptDialog.svelte';
	import ReflowDayDialog from '#lib/components/shared/ReflowDayDialog.svelte';
	import DurationPromptDialog from '#lib/components/shared/DurationPromptDialog.svelte';
	import PlanningBudgetStrip from '#lib/components/tomorrow/PlanningBudgetStrip.svelte';
	import TomorrowPlanRow from '#lib/components/tomorrow/TomorrowPlanRow.svelte';
	import TomorrowUnfinishedInbox from '#lib/components/tomorrow/TomorrowUnfinishedInbox.svelte';
	import TomorrowBacklogSidebar from '#lib/components/tomorrow/TomorrowBacklogSidebar.svelte';
	import TomorrowUpcomingRoutines from '#lib/components/tomorrow/TomorrowUpcomingRoutines.svelte';
	import TomorrowRoutineGroups from '#lib/components/tomorrow/TomorrowRoutineGroups.svelte';
	import QuickAddTomorrowDialog, {
		type QuickAddMode
	} from '#lib/components/tomorrow/QuickAddTomorrowDialog.svelte';
	import ScheduleSettingsDialog from '#lib/components/sleep/ScheduleSettingsDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createDayScheduleController } from '#lib/stores/day-schedule.svelte.js';
	import { createListNavigation } from '#lib/stores/list-navigation.svelte.js';
	import { addDays, addMinutesToHm } from '#lib/utils/date.js';
	import { fuzzyFilter, type FuzzyKey } from '#lib/utils/fuzzy.js';
	import { formatLocalizedDate } from '#lib/utils/i18n.js';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import { patchJson, postJson, toastWithUndo } from '#lib/client/toast.js';
	import type {
		TomorrowPlanItem,
		TomorrowUnfinishedTodayItem
	} from '#lib/server/services/tomorrow.service.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Main list filters
	let searchQuery = $state('');
	let selectedCategoryId = $state('all');
	let selectedType = $state<'all' | 'WORK' | 'ROUTINE' | 'EVENT'>('all');
	let selectedFocusLevels = $state<FocusLevel[]>([]);
	let selectedGroupFilterId = $state<string | null>(null);

	// Dialog states
	let quickAddOpen = $state(false);
	let quickAddMode = $state<QuickAddMode>('TODO');
	let scheduleDialogOpen = $state(false);

	let editEstimateTarget = $state<TomorrowPlanItem | null>(null);
	let editEstimateMinutes = $state(30);

	let formattedTomorrow = $derived(
		formatLocalizedDate(data.tomorrow.tomorrowStr, {
			weekday: 'long',
			month: 'long',
			day: 'numeric'
		})
	);

	const TOMORROW_TYPE_OPTIONS = $derived([
		{ value: 'all', label: m.common_all_types() },
		{ value: 'WORK', label: m.calendar_filter_work() },
		{ value: 'ROUTINE', label: m.calendar_filter_routines() },
		{ value: 'EVENT', label: m.calendar_filter_events() }
	]);

	const TOMORROW_FUZZY_KEYS: FuzzyKey<TomorrowPlanItem>[] = [
		{ name: 'title', weight: 3, get: (item) => item.title },
		{ name: 'activity', weight: 1.5, get: (item) => item.activityName },
		{ name: 'category', weight: 1.5, get: (item) => item.categoryName },
		{ name: 'groups', weight: 1.2, get: (item) => item.groups.map((g) => g.name) },
		{ name: 'tags', weight: 1.2, get: (item) => item.tags.map((t) => t.name) },
		{ name: 'subtitle', weight: 1, get: (item) => item.subtitle }
	];

	function matchesFacetFilters(item: TomorrowPlanItem): boolean {
		if (selectedType !== 'all' && item.planCategory !== selectedType) return false;
		if (selectedCategoryId !== 'all' && item.categoryId !== selectedCategoryId) return false;
		if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(item.focusLevel)) {
			return false;
		}
		if (selectedGroupFilterId !== null) {
			if (item.kind !== 'ROUTINE' || !item.groups.some((g) => g.id === selectedGroupFilterId)) {
				return false;
			}
		}
		return true;
	}

	let filteredScheduled = $derived(
		fuzzyFilter(data.tomorrow.scheduledItems.filter(matchesFacetFilters), searchQuery, {
			keys: TOMORROW_FUZZY_KEYS,
			preserveOrder: true
		})
	);
	let filteredFlexible = $derived(
		fuzzyFilter(data.tomorrow.flexibleItems.filter(matchesFacetFilters), searchQuery, {
			keys: TOMORROW_FUZZY_KEYS,
			preserveOrder: true
		})
	);

	// Reorderable flexible subset (Todos & Plan items — routines have fixed recurrence ordering)
	let reorderableFlexible = $derived(
		filteredFlexible.filter((item) => item.kind === 'TODO' || item.kind === 'PLAN')
	);

	let selectableItems = $derived([...filteredScheduled, ...filteredFlexible]);

	function getEffectiveEndTime(item: TomorrowPlanItem): string | null {
		const minutes =
			item.estimatedMinutes !== null && item.estimatedMinutes > 0 ? item.estimatedMinutes : 30;
		return addMinutesToHm(item.time, minutes);
	}

	function getSnapAfterTimeForItem(item: TomorrowPlanItem): string | null {
		const idx = filteredScheduled.findIndex((x) => x.id === item.id);
		if (idx > 0) {
			const prevEndTime = getEffectiveEndTime(filteredScheduled[idx - 1]);
			return prevEndTime && prevEndTime !== item.time ? prevEndTime : null;
		}
		if (idx === -1 && filteredScheduled.length > 0) {
			return getEffectiveEndTime(filteredScheduled[filteredScheduled.length - 1]);
		}
		return null;
	}

	const schedule = createDayScheduleController<TomorrowPlanItem>({
		getAllItems: () => [...data.tomorrow.scheduledItems, ...data.tomorrow.flexibleItems],
		getFilteredScheduled: () => filteredScheduled,
		getRolloverMinutes: () => data.tomorrow.dayCycle.rolloverMinutes,
		getDefaultDateStr: () => data.tomorrow.tomorrowStr,
		getTomorrowDateStr: () => data.tomorrow.tomorrowStr,
		messages: {
			timeSet: (title, time) => m.tomorrow_scheduled_at_toast({ title, time }),
			timeCleared: (title) => m.tomorrow_moved_anytime_toast({ title }),
			timeRestored: (title) => m.today_restored_time_toast({ title }),
			routinePostponedTomorrow: (title) => m.common_moved_tomorrow_toast({ title }),
			routinePostponedDate: (title, date) => m.common_moved_date_toast({ title, date }),
			routineRestored: (name) => m.routines_restored_schedule_toast({ name }),
			itemRestored: (title) => m.tomorrow_restored_toast({ title })
		}
	});

	function canReorderSelected(direction: -1 | 1): boolean {
		const item = planNav.selectedItem;
		if (!item) return false;
		if (item.time) {
			const idx = filteredScheduled.findIndex((x) => x.id === item.id);
			if (idx < 0) return false;
			const targetIdx = idx + direction;
			return targetIdx >= 0 && targetIdx < filteredScheduled.length;
		}
		const idx = reorderableFlexible.findIndex((x) => x.id === item.id);
		if (idx < 0) return false;
		const targetIdx = idx + direction;
		return targetIdx >= 0 && targetIdx < reorderableFlexible.length;
	}

	const planNav = createListNavigation({
		getItems: () => selectableItems,
		getId: (item) => item.id,
		onOpen: (item) => schedule.handleOpenOrSwap(item)
	});

	useShortcuts({
		'page.create': {
			run: () => openQuickAdd('WORK_BLOCK'),
			label: () => m.common_add()
		}
	});

	useShortcuts(
		{
			'tomorrow.snapAfterPrev': {
				run: () => {
					const item = planNav.selectedItem;
					const nextTime = item ? getSnapAfterTimeForItem(item) : null;
					if (item && nextTime) void schedule.updateTime(item, nextTime);
				},
				when: () => Boolean(planNav.selectedItem && getSnapAfterTimeForItem(planNav.selectedItem))
			},
			'tomorrow.changeTime': () => {
				if (planNav.selectedItem) schedule.openChangeTime(planNav.selectedItem);
			},
			'tomorrow.editDuration': () => {
				if (planNav.selectedItem) handleOpenEditEstimate(planNav.selectedItem);
			},
			'tomorrow.pushNextDay': () => {
				if (planNav.selectedItem) handlePostponePlusOne(planNav.selectedItem);
			},
			'tomorrow.moveDate': () => {
				if (planNav.selectedItem) handleOpenPostponeDate(planNav.selectedItem);
			},
			'tomorrow.moveDown': {
				run: () => {
					const item = planNav.selectedItem;
					if (!item) return;
					if (item.time) void schedule.moveScheduled(item, 1);
					else void reorderFlexible(item, 1);
				},
				when: () => canReorderSelected(1)
			},
			'tomorrow.moveUp': {
				run: () => {
					const item = planNav.selectedItem;
					if (!item) return;
					if (item.time) void schedule.moveScheduled(item, -1);
					else void reorderFlexible(item, -1);
				},
				when: () => canReorderSelected(-1)
			},
			'tomorrow.swap': () => {
				if (planNav.selectedItem) schedule.toggleSwap(planNav.selectedItem);
			},
			'tomorrow.removeOrUnplan': () => {
				const item = planNav.selectedItem;
				if (!item) return;
				if (item.kind === 'PLAN') {
					void schedule.deletePlanItem(item);
				} else if (item.kind === 'TODO') {
					void handleUnplanTodo(item);
				} else if (item.kind === 'ROUTINE') {
					void handleSkipRoutineTomorrow(item);
				}
			}
		},
		{ when: () => planNav.selectedItem !== null }
	);

	let overlapCount = $derived(
		data.tomorrow.scheduledItems.filter((i) => i.overlappingWith.length > 0).length
	);

	let hasActiveFilters = $derived(
		searchQuery.trim() !== '' ||
			selectedCategoryId !== 'all' ||
			selectedType !== 'all' ||
			selectedFocusLevels.length > 0 ||
			selectedGroupFilterId !== null
	);

	function clearFilters() {
		searchQuery = '';
		selectedCategoryId = 'all';
		selectedType = 'all';
		selectedFocusLevels = [];
		selectedGroupFilterId = null;
	}

	let activeGroupFilterName = $derived(
		selectedGroupFilterId
			? (data.tomorrow.routineGroups.find((g) => g.groupId === selectedGroupFilterId)?.name ?? null)
			: null
	);

	function openQuickAdd(mode: QuickAddMode) {
		quickAddMode = mode;
		quickAddOpen = true;
	}

	// Row Actions
	function handleOpenEditEstimate(item: TomorrowPlanItem) {
		editEstimateTarget = item;
		editEstimateMinutes = item.estimatedMinutes ?? 30;
	}

	async function submitEditEstimate() {
		if (!editEstimateTarget) return;
		const target = editEstimateTarget;
		const mins = Math.max(1, Math.min(720, Math.round(Number(editEstimateMinutes))));
		if (!Number.isFinite(mins)) return;

		let ok = false;
		if (target.kind === 'ROUTINE' && target.routineId) {
			ok = await patchJson(`/api/routines/${target.routineId}/estimate`, {
				estimatedMinutes: Math.min(360, mins)
			});
		} else if (target.kind === 'TODO' && target.todoId) {
			ok = await postJson(`/api/todos/${target.todoId}/reschedule`, {
				estimatedMinutes: mins
			});
		} else if (target.kind === 'PLAN' && target.planItemId) {
			ok = await postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
				plannedMinutes: mins
			});
		}

		if (ok) {
			editEstimateTarget = null;
			await invalidateAll();
			toast(m.common_updated_duration_toast({ title: target.title, minutes: String(mins) }));
		} else {
			toast.error(m.common_update_estimate_error());
		}
	}

	function handlePostponePlusOne(item: TomorrowPlanItem) {
		const dayAfter = addDays(data.tomorrow.tomorrowStr, 1);
		void schedule.rescheduleToDate(item, dayAfter, false);
	}

	function handleOpenPostponeDate(item: TomorrowPlanItem) {
		schedule.openPostponeDate(item, addDays(data.tomorrow.tomorrowStr, 1));
	}

	async function handleUnplanTodo(item: TomorrowPlanItem) {
		if (!item.todoId) return;
		const ok = await postJson(`/api/todos/${item.todoId}/reschedule`, { plannedDate: null });
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.todos_moved_backlog_toast({ title: item.title }),
				() =>
					postJson(`/api/todos/${item.todoId}/reschedule`, {
						plannedDate: data.tomorrow.tomorrowStr
					}),
				{ undoSuccessMessage: m.tomorrow_restored_toast({ title: item.title }) }
			);
		} else {
			toast.error(m.todos_unplan_error());
		}
	}

	async function handleSkipRoutineTomorrow(item: TomorrowPlanItem) {
		if (!item.routineId) return;
		const routineId = item.routineId;
		const ok = await postJson(`/api/routines/${routineId}/skip`, {
			targetDate: data.tomorrow.tomorrowStr
		});
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.tomorrow_skipped_toast({ title: item.title }),
				() => postJson(`/api/routines/${routineId}/clear-schedule`),
				{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
			);
		}
	}

	async function reorderFlexible(item: TomorrowPlanItem, direction: -1 | 1) {
		const visibleList = reorderableFlexible;
		const visibleIdx = visibleList.findIndex((x) => x.id === item.id);
		const visibleSwapIdx = visibleIdx + direction;
		if (visibleIdx < 0 || visibleSwapIdx < 0 || visibleSwapIdx >= visibleList.length) return;

		const neighbor = visibleList[visibleSwapIdx];
		// Perform the swap inside the full unfiltered list so hidden items keep their sort order
		const fullList = data.tomorrow.flexibleItems.filter(
			(x) => x.kind === 'TODO' || x.kind === 'PLAN'
		);
		const fullIdx = fullList.findIndex((x) => x.id === item.id);
		const fullSwapIdx = fullList.findIndex((x) => x.id === neighbor.id);
		if (fullIdx < 0 || fullSwapIdx < 0) return;

		[fullList[fullIdx], fullList[fullSwapIdx]] = [fullList[fullSwapIdx], fullList[fullIdx]];

		const payload = fullList.map((x) => ({
			kind: x.kind as 'TODO' | 'PLAN',
			id: x.kind === 'TODO' ? x.todoId! : x.planItemId!
		}));

		const ok = await postJson('/api/planner/reorder', { items: payload });
		if (ok) {
			await invalidateAll();
		} else {
			toast.error(m.tomorrow_reorder_error());
		}
	}

	// Sidebar Inbox Actions
	async function moveUnfinishedToTomorrow(item: TomorrowUnfinishedTodayItem) {
		if (item.kind === 'TODO') {
			const ok = await postJson(`/api/todos/${item.entityId}/reschedule`, {
				plannedDate: data.tomorrow.tomorrowStr
			});
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_moved_tomorrow_toast({ title: item.title }),
					() =>
						postJson(`/api/todos/${item.entityId}/reschedule`, {
							plannedDate: data.tomorrow.todayStr
						}),
					{ undoSuccessMessage: m.routines_restored_today_toast({ name: item.title }) }
				);
			}
		} else {
			const ok = await postJson(`/api/routines/${item.entityId}/postpone`, {
				untilDate: data.tomorrow.tomorrowStr
			});
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_moved_tomorrow_toast({ title: item.title }),
					() => postJson(`/api/routines/${item.entityId}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: item.title }) }
				);
			}
		}
	}

	async function skipUnfinishedTodayRoutine(item: TomorrowUnfinishedTodayItem) {
		if (item.kind !== 'ROUTINE') return;
		const ok = await postJson(`/api/routines/${item.entityId}/skip`, {
			targetDate: data.tomorrow.todayStr
		});
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.tomorrow_skipped_toast({ title: item.title }),
				() => postJson(`/api/routines/${item.entityId}/clear-schedule`),
				{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
			);
		}
	}

	async function planBacklogTodoForTomorrow(todo: ActivityTodoView) {
		const ok = await postJson(`/api/todos/${todo.id}/reschedule`, {
			plannedDate: data.tomorrow.tomorrowStr
		});
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.tomorrow_added_todo_toast({ title: todo.title }),
				() => postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: null }),
				{ undoSuccessMessage: m.todos_returned_backlog_toast({ title: todo.title }) }
			);
		} else {
			toast.error(m.todos_plan_error());
		}
	}

	async function pullUpcomingRoutineToTomorrow(routineId: string, routineName: string) {
		const ok = await postJson(`/api/routines/${routineId}/pull`, {
			targetDate: data.tomorrow.tomorrowStr
		});
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.tomorrow_pulled_toast({ title: routineName }),
				() => postJson(`/api/routines/${routineId}/clear-schedule`),
				{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: routineName }) }
			);
		}
	}
</script>

<svelte:head>
	<title>{m.nav_tomorrow()} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-5">
	<PlanningBudgetStrip
		formattedDate={formattedTomorrow}
		budget={data.tomorrow.budget}
		wakeTime={data.tomorrow.schedule.wakeTime}
		bedTime={data.tomorrow.schedule.bedTime}
		{overlapCount}
		onOpenSchedule={() => (scheduleDialogOpen = true)}
	/>

	<!-- Filter & Add Toolbar -->
	<FilterBar
		bind:search={searchQuery}
		searchPlaceholder={m.tomorrow_filter_placeholder()}
		typeOptions={TOMORROW_TYPE_OPTIONS}
		bind:selectedType
		categories={data.tomorrow.categories}
		bind:selectedCategoryId
		bind:selectedFocusLevels
		activeGroupBadgeName={activeGroupFilterName}
		onClearGroupBadge={() => (selectedGroupFilterId = null)}
		{hasActiveFilters}
		onReset={clearFilters}
	>
		{#snippet trailing()}
			<Button onclick={() => openQuickAdd('WORK_BLOCK')}>
				<Plus class="size-4" />
				{m.common_add()}
				<ShortcutHint
					id="page.create"
					variant="kbd"
					class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
				/>
			</Button>
		{/snippet}
	</FilterBar>

	<div class="grid gap-8 lg:grid-cols-3">
		<!-- Main Column: Tomorrow's Plan Builder -->
		<div class="space-y-6 lg:col-span-2">
			{#if schedule.swapSource}
				<div
					class="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
				>
					<div class="flex min-w-0 items-center gap-2">
						<ArrowLeftRight class="size-3.5 shrink-0 text-primary" />
						<span class="truncate font-medium">
							{m.schedule_swap_banner({ title: schedule.swapSource.title })}
						</span>
					</div>
					<Button variant="ghost" size="xs" onclick={schedule.cancelSwap}>
						{m.schedule_swap_cancel()}
					</Button>
				</div>
			{/if}

			{#if filteredScheduled.length === 0 && filteredFlexible.length === 0}
				<div
					class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed py-12 text-center"
				>
					<Sparkles class="size-7 text-muted-foreground/70" />
					<p class="text-sm font-medium">
						{hasActiveFilters ? m.tomorrow_empty_filtered_title() : m.tomorrow_empty_blank_title()}
					</p>
					<p class="text-xs text-muted-foreground">
						{hasActiveFilters ? m.tomorrow_empty_filtered_desc() : m.tomorrow_empty_blank_desc()}
					</p>
					{#if hasActiveFilters}
						<Button variant="outline" size="xs" onclick={clearFilters}>
							{m.tomorrow_clear_filters()}
						</Button>
					{/if}
				</div>
			{:else}
				{#if filteredScheduled.length > 0}
					<section class="space-y-2">
						<div class="flex items-center justify-between gap-2">
							<h2 class="text-sm font-semibold tracking-tight">
								{m.tomorrow_scheduled_heading({ count: String(filteredScheduled.length) })}
							</h2>
							<div class="flex items-center gap-2">
								<span class="hidden text-xs text-muted-foreground sm:inline">
									{m.tomorrow_scheduled_hint()}
								</span>
								{#if data.tomorrow.scheduledItems.length > 0}
									<Button
										variant="ghost"
										size="xs"
										class="text-muted-foreground"
										onclick={() => (schedule.reflowDialogOpen = true)}
									>
										<ListRestart class="size-3.5" />
										{m.schedule_reflow_btn()}
									</Button>
								{/if}
							</div>
						</div>

						<div class="border-t">
							{#each filteredScheduled as item, schedIdx (item.id)}
								<TomorrowPlanRow
									{item}
									todayStr={data.tomorrow.todayStr}
									showTimeColumn={true}
									selected={planNav.isSelected(item.id)}
									onSelect={() => planNav.select(item.id)}
									isSwapSource={schedule.swapSource?.id === item.id}
									swapModeActive={schedule.swapSource !== null}
									onStartSwap={schedule.startSwap}
									onSwapWith={schedule.completeSwap}
									onToggleAllowOverlap={schedule.toggleAllowOverlap}
									canMoveUp={schedIdx > 0}
									canMoveDown={schedIdx < filteredScheduled.length - 1}
									onMoveUp={(i) => void schedule.moveScheduled(i, -1)}
									onMoveDown={(i) => void schedule.moveScheduled(i, 1)}
									snapAfterTime={getSnapAfterTimeForItem(item)}
									onChangeTime={schedule.openChangeTime}
									onSnapToTime={(target, nextTime) => void schedule.updateTime(target, nextTime)}
									onEditEstimate={handleOpenEditEstimate}
									onPostponePlusOne={handlePostponePlusOne}
									onPostponeDate={handleOpenPostponeDate}
									onUnplanTodo={handleUnplanTodo}
									onSkipRoutine={handleSkipRoutineTomorrow}
									onDeletePlanItem={(target) => void schedule.deletePlanItem(target)}
									onFilterGroup={(gid) =>
										(selectedGroupFilterId = selectedGroupFilterId === gid ? null : gid)}
								/>
							{/each}
						</div>
					</section>
				{/if}

				{#if filteredFlexible.length > 0}
					<section class="space-y-2">
						<div class="flex items-center justify-between">
							<h2 class="text-sm font-semibold tracking-tight">
								{m.tomorrow_anytime_heading({ count: String(filteredFlexible.length) })}
							</h2>
							<span class="text-xs text-muted-foreground">
								{m.tomorrow_anytime_hint()}
							</span>
						</div>

						<div class="divide-y border-t">
							{#each filteredFlexible as item (item.id)}
								{@const reorderIdx = reorderableFlexible.findIndex((x) => x.id === item.id)}
								<TomorrowPlanRow
									{item}
									todayStr={data.tomorrow.todayStr}
									showTimeColumn={false}
									selected={planNav.isSelected(item.id)}
									onSelect={() => planNav.select(item.id)}
									isSwapSource={schedule.swapSource?.id === item.id}
									swapModeActive={schedule.swapSource !== null}
									onStartSwap={schedule.startSwap}
									onSwapWith={schedule.completeSwap}
									onToggleAllowOverlap={schedule.toggleAllowOverlap}
									snapAfterTime={getSnapAfterTimeForItem(item)}
									canMoveUp={reorderIdx > 0}
									canMoveDown={reorderIdx >= 0 && reorderIdx < reorderableFlexible.length - 1}
									onMoveUp={(i) => reorderFlexible(i, -1)}
									onMoveDown={(i) => reorderFlexible(i, 1)}
									onChangeTime={schedule.openChangeTime}
									onSnapToTime={(target, nextTime) => void schedule.updateTime(target, nextTime)}
									onEditEstimate={handleOpenEditEstimate}
									onPostponePlusOne={handlePostponePlusOne}
									onPostponeDate={handleOpenPostponeDate}
									onUnplanTodo={handleUnplanTodo}
									onSkipRoutine={handleSkipRoutineTomorrow}
									onDeletePlanItem={(target) => void schedule.deletePlanItem(target)}
									onFilterGroup={(gid) =>
										(selectedGroupFilterId = selectedGroupFilterId === gid ? null : gid)}
								/>
							{/each}
						</div>
					</section>
				{/if}
			{/if}
		</div>

		<!-- Right Column: Planning Inbox -->
		<aside class="space-y-6">
			<TomorrowUnfinishedInbox
				items={data.tomorrow.unfinishedToday}
				todayStr={data.tomorrow.todayStr}
				onMoveToTomorrow={moveUnfinishedToTomorrow}
				onSkipTodayRoutine={skipUnfinishedTodayRoutine}
			/>

			<TomorrowBacklogSidebar
				backlogTodos={data.tomorrow.backlogTodos}
				todayStr={data.tomorrow.todayStr}
				tomorrowStr={data.tomorrow.tomorrowStr}
				activities={data.tomorrow.activities}
				onPlanTodo={planBacklogTodoForTomorrow}
			/>

			<TomorrowUpcomingRoutines
				routines={data.tomorrow.upcomingRoutines}
				onPullToTomorrow={pullUpcomingRoutineToTomorrow}
			/>

			<TomorrowRoutineGroups
				groups={data.tomorrow.routineGroups}
				{selectedGroupFilterId}
				onSelectGroupFilter={(id) => (selectedGroupFilterId = id)}
			/>
		</aside>
	</div>
</div>

<!-- Dialogs -->
<QuickAddTomorrowDialog
	bind:open={quickAddOpen}
	initialMode={quickAddMode}
	tomorrowStr={data.tomorrow.tomorrowStr}
	activities={data.tomorrow.activities}
	categories={data.tomorrow.categories}
	onClose={() => (quickAddOpen = false)}
/>

<TimePromptDialog
	open={schedule.changeTimeTarget !== null}
	title={m.calendar_set_time_title({ title: schedule.changeTimeTarget?.title ?? '' })}
	description={m.tomorrow_set_time_desc()}
	label={m.calendar_start_time_label()}
	submitLabel={m.calendar_save_start_time()}
	bind:value={schedule.changeTimeValue}
	cascadeItems={schedule.allSchedulables}
	cascadeTargetRowId={schedule.changeTimeTarget?.id ?? null}
	rolloverMinutes={data.tomorrow.dayCycle.rolloverMinutes}
	onSubmit={schedule.submitChangeTime}
	onSubmitCascade={schedule.submitCascade}
	onClose={schedule.closeChangeTime}
/>

<ReflowDayDialog
	open={schedule.reflowDialogOpen}
	description={m.schedule_reflow_desc_tomorrow()}
	items={schedule.allSchedulables}
	defaultStartTime={data.tomorrow.scheduledItems[0]?.time ?? data.tomorrow.schedule.wakeTime}
	rolloverMinutes={data.tomorrow.dayCycle.rolloverMinutes}
	onSubmit={schedule.submitReflow}
	onClose={() => (schedule.reflowDialogOpen = false)}
/>

<DurationPromptDialog
	open={editEstimateTarget !== null}
	title={m.calendar_edit_duration_title({ title: editEstimateTarget?.title ?? '' })}
	description={m.tomorrow_edit_duration_desc()}
	inputId="edit-est-min"
	bind:value={editEstimateMinutes}
	onSubmit={submitEditEstimate}
	onClose={() => (editEstimateTarget = null)}
/>

<DatePromptDialog
	open={schedule.postponeTarget !== null}
	title={m.calendar_move_title({ title: schedule.postponeTarget?.title ?? '' })}
	description={m.calendar_move_desc()}
	bind:value={schedule.postponeDateValue}
	onSubmit={() => {
		if (schedule.postponeTarget && schedule.postponeDateValue) {
			return schedule.rescheduleToDate(schedule.postponeTarget, schedule.postponeDateValue, false);
		}
	}}
	onClose={schedule.closePostponeDate}
/>

<ScheduleSettingsDialog
	bind:open={scheduleDialogOpen}
	currentWakeTime={data.tomorrow.schedule.wakeTime}
	currentBedTime={data.tomorrow.schedule.bedTime}
	currentSleepTargetMinutes={data.user.sleepTargetMinutes}
	onClose={() => (scheduleDialogOpen = false)}
/>
