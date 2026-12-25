<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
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
	import { createListNavigation } from '#lib/stores/list-navigation.svelte.js';
	import { addDays, addMinutesToHm } from '#lib/utils/date.js';
	import { formatLocalizedDate } from '#lib/utils/i18n.js';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import { patchJson, postJson, toastWithUndo } from '#lib/client/toast.js';
	import { applyScheduleChanges, toggleItemAllowOverlap } from '#lib/client/schedule-actions.js';
	import {
		computeAdjacentSwapSchedule,
		computeDirectSwapSchedule,
		type SchedulableItem,
		type ScheduleTimeChange
	} from '#lib/domain/schedule-reorder.js';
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

	let changeTimeTarget = $state<TomorrowPlanItem | null>(null);
	let changeTimeValue = $state('');

	let editEstimateTarget = $state<TomorrowPlanItem | null>(null);
	let editEstimateMinutes = $state(30);

	let postponeTarget = $state<TomorrowPlanItem | null>(null);
	let postponeDateValue = $state('');

	// Hidden progressive forms
	let postponeRoutineForm: HTMLFormElement | undefined = $state();
	let postponeRoutineId = $state('');
	let postponeRoutineTitle = $state('');
	let postponeRoutineUntilDate = $state('');

	let skipRoutineForm: HTMLFormElement | undefined = $state();
	let skipRoutineId = $state('');
	let skipRoutineTitle = $state('');
	let skipRoutineTargetDate = $state('');

	let pullRoutineForm: HTMLFormElement | undefined = $state();
	let pullRoutineId = $state('');
	let pullRoutineTitle = $state('');

	let deletePlanForm: HTMLFormElement | undefined = $state();
	let deletePlanId = $state('');
	let deletePlanTitle = $state('');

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

	function matchesFilters(item: TomorrowPlanItem): boolean {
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
		const q = searchQuery.trim().toLowerCase();
		if (q) {
			const hay = [
				item.title,
				item.subtitle ?? '',
				item.categoryName ?? '',
				item.activityName ?? '',
				...item.groups.map((g) => g.name),
				...item.tags.map((t) => t.name)
			]
				.join(' ')
				.toLowerCase();
			if (!hay.includes(q)) return false;
		}
		return true;
	}

	let filteredScheduled = $derived(data.tomorrow.scheduledItems.filter(matchesFilters));
	let filteredFlexible = $derived(data.tomorrow.flexibleItems.filter(matchesFilters));

	// Reorderable flexible subset (Todos & Plan items — routines have fixed recurrence ordering)
	let reorderableFlexible = $derived(
		filteredFlexible.filter((item) => item.kind === 'TODO' || item.kind === 'PLAN')
	);

	let selectableItems = $derived([...filteredScheduled, ...filteredFlexible]);

	function getTomorrowDetailHref(item: TomorrowPlanItem): string | null {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	}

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

	let swapSource = $state<TomorrowPlanItem | null>(null);
	let reflowDialogOpen = $state(false);

	function toSchedulable(item: TomorrowPlanItem): SchedulableItem | null {
		const entityId =
			item.kind === 'ROUTINE'
				? item.routineId
				: item.kind === 'TODO'
					? item.todoId
					: item.planItemId;
		if (!entityId) return null;
		return {
			rowId: item.id,
			kind: item.kind,
			entityId,
			title: item.title,
			time: item.time,
			estimatedMinutes: item.estimatedMinutes,
			isFixedByDefault: item.kind === 'PLAN' && item.planType === 'EVENT',
			allowOverlap: item.allowOverlap
		};
	}

	let allSchedulableTomorrow = $derived(
		[...data.tomorrow.scheduledItems, ...data.tomorrow.flexibleItems]
			.map(toSchedulable)
			.filter((x): x is SchedulableItem => x !== null)
	);

	let scheduledSchedulablesTomorrow = $derived(
		filteredScheduled.map(toSchedulable).filter((x): x is SchedulableItem => x !== null)
	);

	async function handleMoveScheduled(item: TomorrowPlanItem, direction: -1 | 1) {
		const changes = computeAdjacentSwapSchedule(
			scheduledSchedulablesTomorrow,
			item.id,
			direction,
			data.tomorrow.dayCycle.rolloverMinutes
		);
		if (changes.length === 0) return;
		const other = changes.find((c) => c.rowId !== item.id);
		await applyScheduleChanges(
			changes,
			other
				? m.schedule_swapped_toast({ a: item.title, b: other.title })
				: m.schedule_cascaded_toast({ count: String(changes.length) })
		);
	}

	async function handleCompleteSwap(target: TomorrowPlanItem) {
		const source = swapSource;
		swapSource = null;
		if (!source || source.id === target.id) return;
		const a = toSchedulable(source);
		const b = toSchedulable(target);
		if (!a || !b) return;
		const changes = computeDirectSwapSchedule(a, b, data.tomorrow.dayCycle.rolloverMinutes);
		if (changes.length === 0) return;
		await applyScheduleChanges(
			changes,
			m.schedule_swapped_toast({ a: source.title, b: target.title })
		);
	}

	async function handleSubmitCascade(changes: ScheduleTimeChange[]) {
		changeTimeTarget = null;
		await applyScheduleChanges(
			changes,
			m.schedule_cascaded_toast({ count: String(changes.length) })
		);
	}

	async function handleSubmitReflow(changes: ScheduleTimeChange[]) {
		reflowDialogOpen = false;
		await applyScheduleChanges(
			changes,
			m.schedule_cascaded_toast({ count: String(changes.length) })
		);
	}

	async function handleToggleAllowOverlap(item: TomorrowPlanItem) {
		const s = toSchedulable(item);
		if (!s) return;
		await toggleItemAllowOverlap(s.kind, s.entityId, !item.allowOverlap);
	}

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
		onOpen: (item) => {
			if (swapSource) {
				if (swapSource.id !== item.id) {
					void handleCompleteSwap(item);
				} else {
					swapSource = null;
				}
				return;
			}
			const href = getTomorrowDetailHref(item);
			if (href) void goto(href);
		}
	});

	useShortcuts(
		{
			'list.clear': () => {
				swapSource = null;
			}
		},
		{ when: () => swapSource !== null }
	);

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
					if (item && nextTime) void updateItemTime(item, nextTime);
				},
				when: () => Boolean(planNav.selectedItem && getSnapAfterTimeForItem(planNav.selectedItem))
			},
			'tomorrow.changeTime': () => {
				if (planNav.selectedItem) handleOpenChangeTime(planNav.selectedItem);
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
					if (item.time) void handleMoveScheduled(item, 1);
					else void reorderFlexible(item, 1);
				},
				when: () => canReorderSelected(1)
			},
			'tomorrow.moveUp': {
				run: () => {
					const item = planNav.selectedItem;
					if (!item) return;
					if (item.time) void handleMoveScheduled(item, -1);
					else void reorderFlexible(item, -1);
				},
				when: () => canReorderSelected(-1)
			},
			'tomorrow.swap': () => {
				const item = planNav.selectedItem;
				if (!item) return;
				if (swapSource) {
					if (swapSource.id === item.id) {
						swapSource = null;
					} else {
						void handleCompleteSwap(item);
					}
				} else {
					swapSource = item;
				}
			},
			'tomorrow.removeOrUnplan': () => {
				const item = planNav.selectedItem;
				if (!item) return;
				if (item.kind === 'PLAN') {
					handleDeletePlanItem(item);
				} else if (item.kind === 'TODO') {
					void handleUnplanTodo(item);
				} else if (item.kind === 'ROUTINE') {
					handleSkipRoutineTomorrow(item);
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
	function handleOpenChangeTime(item: TomorrowPlanItem) {
		changeTimeTarget = item;
		changeTimeValue = item.time ?? '';
	}

	async function updateItemTime(target: TomorrowPlanItem, nextTime: string | null) {
		const prevTime = target.time;

		let ok = false;
		if (target.kind === 'ROUTINE' && target.routineId) {
			ok = await postJson(`/api/routines/${target.routineId}/reschedule-time`, {
				preferredTime: nextTime
			});
		} else if (target.kind === 'TODO' && target.todoId) {
			ok = await postJson(`/api/todos/${target.todoId}/reschedule`, {
				preferredTime: nextTime
			});
		} else if (target.kind === 'PLAN' && target.planItemId) {
			ok = await postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
				startTime: nextTime
			});
		}

		if (ok) {
			if (changeTimeTarget?.id === target.id) {
				changeTimeTarget = null;
			}
			await invalidateAll();
			toastWithUndo(
				nextTime
					? m.tomorrow_scheduled_at_toast({ title: target.title, time: nextTime })
					: m.tomorrow_moved_anytime_toast({ title: target.title }),
				() => {
					if (target.kind === 'ROUTINE' && target.routineId) {
						return postJson(`/api/routines/${target.routineId}/reschedule-time`, {
							preferredTime: prevTime
						});
					}
					if (target.kind === 'TODO' && target.todoId) {
						return postJson(`/api/todos/${target.todoId}/reschedule`, {
							preferredTime: prevTime
						});
					}
					return postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
						startTime: prevTime
					});
				},
				{ undoSuccessMessage: m.today_restored_time_toast({ title: target.title }) }
			);
		} else {
			toast.error(m.common_update_time_error());
		}
	}

	async function submitChangeTime() {
		if (!changeTimeTarget) return;
		await updateItemTime(changeTimeTarget, changeTimeValue.trim() || null);
	}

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

	async function moveItemToDate(item: TomorrowPlanItem, targetDate: string) {
		if (item.kind === 'ROUTINE' && item.routineId) {
			postponeRoutineId = item.routineId;
			postponeRoutineTitle = item.title;
			postponeRoutineUntilDate = targetDate;
			postponeTarget = null;
			queueMicrotask(() => postponeRoutineForm?.requestSubmit());
			return;
		}
		if (item.kind === 'TODO' && item.todoId) {
			const prevDate = item.plannedDate;
			const ok = await postJson(`/api/todos/${item.todoId}/reschedule`, {
				plannedDate: targetDate
			});
			if (ok) {
				postponeTarget = null;
				await invalidateAll();
				toastWithUndo(
					m.common_moved_date_toast({ title: item.title, date: targetDate }),
					() => postJson(`/api/todos/${item.todoId}/reschedule`, { plannedDate: prevDate }),
					{ undoSuccessMessage: m.tomorrow_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.todos_reschedule_error());
			}
			return;
		}
		if (item.kind === 'PLAN' && item.planItemId) {
			const prevDate = item.plannedDate;
			const ok = await postJson(`/api/plan-items/${item.planItemId}/reschedule`, {
				date: targetDate
			});
			if (ok) {
				postponeTarget = null;
				await invalidateAll();
				toastWithUndo(
					m.common_moved_date_toast({ title: item.title, date: targetDate }),
					() => postJson(`/api/plan-items/${item.planItemId}/reschedule`, { date: prevDate }),
					{ undoSuccessMessage: m.tomorrow_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.common_reschedule_item_error());
			}
		}
	}

	function handlePostponePlusOne(item: TomorrowPlanItem) {
		const dayAfter = addDays(data.tomorrow.tomorrowStr, 1);
		moveItemToDate(item, dayAfter);
	}

	function handleOpenPostponeDate(item: TomorrowPlanItem) {
		postponeTarget = item;
		postponeDateValue = addDays(data.tomorrow.tomorrowStr, 1);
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

	function handleSkipRoutineTomorrow(item: TomorrowPlanItem) {
		if (!item.routineId) return;
		skipRoutineId = item.routineId;
		skipRoutineTitle = item.title;
		skipRoutineTargetDate = data.tomorrow.tomorrowStr;
		queueMicrotask(() => skipRoutineForm?.requestSubmit());
	}

	function handleDeletePlanItem(item: TomorrowPlanItem) {
		if (!item.planItemId) return;
		deletePlanId = item.planItemId;
		deletePlanTitle = item.title;
		queueMicrotask(() => deletePlanForm?.requestSubmit());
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
			postponeRoutineId = item.entityId;
			postponeRoutineTitle = item.title;
			postponeRoutineUntilDate = data.tomorrow.tomorrowStr;
			queueMicrotask(() => postponeRoutineForm?.requestSubmit());
		}
	}

	function skipUnfinishedTodayRoutine(item: TomorrowUnfinishedTodayItem) {
		if (item.kind !== 'ROUTINE') return;
		skipRoutineId = item.entityId;
		skipRoutineTitle = item.title;
		skipRoutineTargetDate = data.tomorrow.todayStr;
		queueMicrotask(() => skipRoutineForm?.requestSubmit());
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

	function pullUpcomingRoutineToTomorrow(routineId: string, routineName: string) {
		pullRoutineId = routineId;
		pullRoutineTitle = routineName;
		queueMicrotask(() => pullRoutineForm?.requestSubmit());
	}
</script>

<svelte:head>
	<title>{m.nav_tomorrow()} · {m.app_name()}</title>
</svelte:head>

<form
	bind:this={postponeRoutineForm}
	method="POST"
	action="?/postponeRoutine"
	class="hidden"
	use:enhance={() => {
		const id = postponeRoutineId;
		const title = postponeRoutineTitle;
		const until = postponeRoutineUntilDate;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					until === data.tomorrow.tomorrowStr
						? m.common_moved_tomorrow_toast({ title })
						: m.common_moved_date_toast({ title, date: until }),
					() => postJson(`/api/routines/${id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: title }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={postponeRoutineId} />
	<input type="hidden" name="untilDate" value={postponeRoutineUntilDate} />
</form>

<form
	bind:this={skipRoutineForm}
	method="POST"
	action="?/skipRoutine"
	class="hidden"
	use:enhance={() => {
		const id = skipRoutineId;
		const title = skipRoutineTitle;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.tomorrow_skipped_toast({ title }),
					() => postJson(`/api/routines/${id}/clear-schedule`),
					{
						undoSuccessMessage: m.common_restored_toast({ title })
					}
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={skipRoutineId} />
	<input type="hidden" name="targetDate" value={skipRoutineTargetDate} />
</form>

<form
	bind:this={pullRoutineForm}
	method="POST"
	action="?/pullRoutine"
	class="hidden"
	use:enhance={() => {
		const id = pullRoutineId;
		const title = pullRoutineTitle;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.tomorrow_pulled_toast({ title }),
					() => postJson(`/api/routines/${id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: title }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={pullRoutineId} />
</form>

<form
	bind:this={deletePlanForm}
	method="POST"
	action="?/deletePlanItem"
	class="hidden"
	use:enhance={() => {
		const title = deletePlanTitle;
		return async ({ result, update }) => {
			if (result.type === 'success') toast(m.common_removed_toast({ title }));
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={deletePlanId} />
</form>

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
			{#if swapSource}
				<div
					class="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
				>
					<div class="flex min-w-0 items-center gap-2">
						<ArrowLeftRight class="size-3.5 shrink-0 text-primary" />
						<span class="truncate font-medium">
							{m.schedule_swap_banner({ title: swapSource.title })}
						</span>
					</div>
					<Button variant="ghost" size="xs" onclick={() => (swapSource = null)}>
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
										onclick={() => (reflowDialogOpen = true)}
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
									showTimeColumn={true}
									selected={planNav.isSelected(item.id)}
									onSelect={() => planNav.select(item.id)}
									isSwapSource={swapSource?.id === item.id}
									swapModeActive={swapSource !== null}
									onStartSwap={(target) => (swapSource = target)}
									onSwapWith={handleCompleteSwap}
									onToggleAllowOverlap={handleToggleAllowOverlap}
									canMoveUp={schedIdx > 0}
									canMoveDown={schedIdx < filteredScheduled.length - 1}
									onMoveUp={(i) => handleMoveScheduled(i, -1)}
									onMoveDown={(i) => handleMoveScheduled(i, 1)}
									snapAfterTime={getSnapAfterTimeForItem(item)}
									onChangeTime={handleOpenChangeTime}
									onSnapToTime={(target, nextTime) => updateItemTime(target, nextTime)}
									onEditEstimate={handleOpenEditEstimate}
									onPostponePlusOne={handlePostponePlusOne}
									onPostponeDate={handleOpenPostponeDate}
									onUnplanTodo={handleUnplanTodo}
									onSkipRoutine={handleSkipRoutineTomorrow}
									onDeletePlanItem={handleDeletePlanItem}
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
									showTimeColumn={false}
									selected={planNav.isSelected(item.id)}
									onSelect={() => planNav.select(item.id)}
									isSwapSource={swapSource?.id === item.id}
									swapModeActive={swapSource !== null}
									onStartSwap={(target) => (swapSource = target)}
									onSwapWith={handleCompleteSwap}
									onToggleAllowOverlap={handleToggleAllowOverlap}
									snapAfterTime={getSnapAfterTimeForItem(item)}
									canMoveUp={reorderIdx > 0}
									canMoveDown={reorderIdx >= 0 && reorderIdx < reorderableFlexible.length - 1}
									onMoveUp={(i) => reorderFlexible(i, -1)}
									onMoveDown={(i) => reorderFlexible(i, 1)}
									onChangeTime={handleOpenChangeTime}
									onSnapToTime={(target, nextTime) => updateItemTime(target, nextTime)}
									onEditEstimate={handleOpenEditEstimate}
									onPostponePlusOne={handlePostponePlusOne}
									onPostponeDate={handleOpenPostponeDate}
									onUnplanTodo={handleUnplanTodo}
									onSkipRoutine={handleSkipRoutineTomorrow}
									onDeletePlanItem={handleDeletePlanItem}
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
				onMoveToTomorrow={moveUnfinishedToTomorrow}
				onSkipTodayRoutine={skipUnfinishedTodayRoutine}
			/>

			<TomorrowBacklogSidebar
				backlogTodos={data.tomorrow.backlogTodos}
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
	open={changeTimeTarget !== null}
	title={m.calendar_set_time_title({ title: changeTimeTarget?.title ?? '' })}
	description={m.tomorrow_set_time_desc()}
	label={m.calendar_start_time_label()}
	submitLabel={m.calendar_save_start_time()}
	bind:value={changeTimeValue}
	cascadeItems={allSchedulableTomorrow}
	cascadeTargetRowId={changeTimeTarget?.id ?? null}
	rolloverMinutes={data.tomorrow.dayCycle.rolloverMinutes}
	onSubmit={submitChangeTime}
	onSubmitCascade={handleSubmitCascade}
	onClose={() => (changeTimeTarget = null)}
/>

<ReflowDayDialog
	open={reflowDialogOpen}
	description={m.schedule_reflow_desc_tomorrow()}
	items={allSchedulableTomorrow}
	defaultStartTime={data.tomorrow.scheduledItems[0]?.time ?? data.tomorrow.schedule.wakeTime}
	rolloverMinutes={data.tomorrow.dayCycle.rolloverMinutes}
	onSubmit={handleSubmitReflow}
	onClose={() => (reflowDialogOpen = false)}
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
	open={postponeTarget !== null}
	title={m.calendar_move_title({ title: postponeTarget?.title ?? '' })}
	description={m.calendar_move_desc()}
	bind:value={postponeDateValue}
	onSubmit={() => {
		if (postponeTarget && postponeDateValue) {
			return moveItemToDate(postponeTarget, postponeDateValue);
		}
	}}
	onClose={() => (postponeTarget = null)}
/>

<ScheduleSettingsDialog
	bind:open={scheduleDialogOpen}
	currentWakeTime={data.tomorrow.schedule.wakeTime}
	currentBedTime={data.tomorrow.schedule.bedTime}
	currentSleepTargetMinutes={data.user.sleepTargetMinutes}
	onClose={() => (scheduleDialogOpen = false)}
/>
