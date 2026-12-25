<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Moon from '@lucide/svelte/icons/moon';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import ListRestart from '@lucide/svelte/icons/list-restart';
	import { toast } from 'svelte-sonner';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import FilterBar from '#lib/components/shared/FilterBar.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import TimePromptDialog from '#lib/components/shared/TimePromptDialog.svelte';
	import ReflowDayDialog from '#lib/components/shared/ReflowDayDialog.svelte';
	import DailyBudgetCard from '#lib/components/dashboard/DailyBudgetCard.svelte';
	import ActiveSessionsStrip from '#lib/components/dashboard/ActiveSessionsStrip.svelte';
	import TodayAgendaRow from '#lib/components/dashboard/TodayAgendaRow.svelte';
	import TodayCompletedSection from '#lib/components/dashboard/TodayCompletedSection.svelte';
	import TodayQuickStartCard from '#lib/components/dashboard/TodayQuickStartCard.svelte';
	import TodayRoutineGroupsSidebar from '#lib/components/dashboard/TodayRoutineGroupsSidebar.svelte';
	import LogRoutineDurationDialog from '#lib/components/dashboard/LogRoutineDurationDialog.svelte';
	import SessionRunnerDialog from '#lib/components/routines/SessionRunnerDialog.svelte';
	import SleepLogDialog from '#lib/components/sleep/SleepLogDialog.svelte';
	import ScheduleSettingsDialog from '#lib/components/sleep/ScheduleSettingsDialog.svelte';
	import { addDays } from '#lib/utils/date.js';
	import { formatLocalizedDate } from '#lib/utils/i18n.js';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import { postFormAction, postJson, toastWithUndo } from '#lib/client/toast.js';
	import { applyScheduleChanges, toggleItemAllowOverlap } from '#lib/client/schedule-actions.js';
	import {
		computeAdjacentSwapSchedule,
		computeDirectSwapSchedule,
		type SchedulableItem,
		type ScheduleTimeChange
	} from '#lib/domain/schedule-reorder.js';
	import { pomodoro } from '#lib/stores/pomodoro.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation } from '#lib/stores/list-navigation.svelte.js';
	import type { RoutineSessionSummary } from '#lib/server/services/routine.service.js';
	import type {
		QuickStartActivityView,
		TodayAgendaItem
	} from '#lib/server/services/today.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let searchQuery = $state('');
	let selectedCategoryId = $state<string>('all');
	let selectedFocusLevels = $state<FocusLevel[]>([]);
	let selectedTagId = $state<string>('all');
	let selectedGroupFilterId = $state<string | null>(null);

	let sleepDialogOpen = $state(false);
	let scheduleDialogOpen = $state(false);
	let runnerSession = $state<RoutineSessionSummary | null>(null);
	let runnerOpen = $state(false);

	// Interactive action dialogs
	let logDurationTarget = $state<TodayAgendaItem | null>(null);
	let logDurationMinutes = $state(10);
	let logDurationNotes = $state('');

	let changeTimeTarget = $state<TodayAgendaItem | null>(null);
	let changeTimeValue = $state('');

	let postponeDateTarget = $state<TodayAgendaItem | null>(null);
	let postponeDateValue = $state('');

	const pendingAgendaIds = new SvelteSet<string>();

	let formattedToday = $derived(
		formatLocalizedDate(data.today.todayStr, {
			weekday: 'long',
			month: 'long',
			day: 'numeric'
		})
	);

	function matchesAgendaFilters(item: TodayAgendaItem): boolean {
		if (pendingAgendaIds.has(item.id)) return false;
		if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(item.focusLevel)) {
			return false;
		}
		if (selectedCategoryId !== 'all' && item.categoryId !== selectedCategoryId) return false;
		if (selectedTagId !== 'all' && !item.tagIds.includes(selectedTagId)) return false;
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

	let filteredScheduled = $derived(data.today.agendaScheduled.filter(matchesAgendaFilters));
	let filteredFlexible = $derived(data.today.agendaFlexible.filter(matchesAgendaFilters));
	let selectableAgendaItems = $derived([...filteredScheduled, ...filteredFlexible]);

	function getAgendaDetailHref(item: TodayAgendaItem): string | null {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	}

	function handleToggleAgendaTimer(item: TodayAgendaItem) {
		if (item.kind === 'ROUTINE' && item.routine) {
			void routineTimer.startDirect(item.routine, 'stopwatch');
			return;
		}
		if (item.kind === 'PLAN' && item.planItemId) {
			const running = timerFlow.activeSessions.some((s) => s.planItemId === item.planItemId);
			if (running) {
				void timerFlow.requestStopByPlanItemId(item.planItemId, item.title);
			} else {
				void timerFlow.requestStartPlanItem({
					planItemId: item.planItemId,
					activityId: item.activityId,
					title: item.title,
					focusLevel: item.focusLevel
				});
			}
			return;
		}
		if (item.activityId) {
			const running = timerFlow.activeSessions.some((s) => s.activityId === item.activityId);
			if (running) {
				void timerFlow.requestStopByActivityId(item.activityId, item.activityName ?? item.title);
			} else {
				void timerFlow.requestStart({
					activityId: item.activityId,
					activityName: item.activityName ?? item.title,
					focusLevel: item.focusLevel,
					preselectedTodoId: item.todoId
				});
			}
		}
	}

	function handleStartAgendaCountdown(item: TodayAgendaItem) {
		if (item.kind === 'ROUTINE' && item.routine) {
			void routineTimer.startDirect(item.routine, 'countdown');
			return;
		}
		if (item.kind === 'PLAN' && item.planItemId) {
			void pomodoro.startDirect({
				planItemId: item.planItemId,
				activityId: item.activityId,
				activityName: item.title,
				focusLevel: item.focusLevel,
				defaultMinutes: item.estimatedMinutes ?? 25
			});
			return;
		}
		if (item.activityId) {
			void pomodoro.startDirect({
				activityId: item.activityId,
				activityName: item.activityName ?? item.title,
				focusLevel: item.focusLevel,
				preselectedTodoId: item.todoId,
				defaultMinutes: item.estimatedMinutes ?? 25
			});
		}
	}

	let swapSource = $state<TodayAgendaItem | null>(null);
	let reflowDialogOpen = $state(false);

	function getRoundedNowHm(): string {
		const now = new Date();
		const totalMin = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 5) * 5;
		const wrapped = totalMin % 1440;
		return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
	}

	function toSchedulable(item: TodayAgendaItem): SchedulableItem | null {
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
			isFixedByDefault: item.kind === 'PLAN' && !item.activityId,
			allowOverlap: item.allowOverlap
		};
	}

	let allSchedulableToday = $derived(
		[...data.today.agendaScheduled, ...data.today.agendaFlexible]
			.map(toSchedulable)
			.filter((x): x is SchedulableItem => x !== null)
	);

	let scheduledSchedulablesToday = $derived(
		filteredScheduled.map(toSchedulable).filter((x): x is SchedulableItem => x !== null)
	);

	async function handleMoveScheduled(item: TodayAgendaItem, direction: -1 | 1) {
		const changes = computeAdjacentSwapSchedule(
			scheduledSchedulablesToday,
			item.id,
			direction,
			data.today.dayCycle.rolloverMinutes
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

	async function handleCompleteSwap(target: TodayAgendaItem) {
		const source = swapSource;
		swapSource = null;
		if (!source || source.id === target.id) return;
		const a = toSchedulable(source);
		const b = toSchedulable(target);
		if (!a || !b) return;
		const changes = computeDirectSwapSchedule(a, b, data.today.dayCycle.rolloverMinutes);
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

	async function handleToggleAllowOverlap(item: TodayAgendaItem) {
		const s = toSchedulable(item);
		if (!s) return;
		await toggleItemAllowOverlap(s.kind, s.entityId, !item.allowOverlap);
	}

	const agendaNav = createListNavigation({
		getItems: () => selectableAgendaItems,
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
			const href = getAgendaDetailHref(item);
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

	useShortcuts(
		{
			'today.complete': () => {
				if (agendaNav.selectedItem) handleCompleteItem(agendaNav.selectedItem);
			},
			'today.timer': {
				run: () => {
					if (agendaNav.selectedItem) handleToggleAgendaTimer(agendaNav.selectedItem);
				},
				when: () => {
					const item = agendaNav.selectedItem;
					return Boolean(item && (item.kind === 'ROUTINE' || item.activityId || item.planItemId));
				}
			},
			'today.openTimer': {
				run: () => {
					if (agendaNav.selectedItem) handleOpenRoutineTimer(agendaNav.selectedItem);
				},
				when: () =>
					Boolean(agendaNav.selectedItem?.kind === 'ROUTINE' && agendaNav.selectedItem.routine)
			},
			'today.countdown': {
				run: () => {
					if (agendaNav.selectedItem) handleStartAgendaCountdown(agendaNav.selectedItem);
				},
				when: () => {
					const item = agendaNav.selectedItem;
					return Boolean(item && (item.kind === 'ROUTINE' || item.activityId || item.planItemId));
				}
			},
			'today.changeTime': () => {
				if (agendaNav.selectedItem) handleOpenChangeTime(agendaNav.selectedItem);
			},
			'today.postponeTomorrow': () => {
				if (agendaNav.selectedItem) handlePostponeTomorrow(agendaNav.selectedItem);
			},
			'today.postponeDate': () => {
				if (agendaNav.selectedItem) handleOpenPostponeDate(agendaNav.selectedItem);
			},
			'today.skipRoutine': {
				run: () => {
					if (agendaNav.selectedItem) handleSkipRoutine(agendaNav.selectedItem);
				},
				when: () => agendaNav.selectedItem?.kind === 'ROUTINE'
			},
			'today.moveUp': {
				run: () => {
					if (agendaNav.selectedItem) void handleMoveScheduled(agendaNav.selectedItem, -1);
				},
				when: () => Boolean(agendaNav.selectedItem?.time)
			},
			'today.moveDown': {
				run: () => {
					if (agendaNav.selectedItem) void handleMoveScheduled(agendaNav.selectedItem, 1);
				},
				when: () => Boolean(agendaNav.selectedItem?.time)
			},
			'today.swap': () => {
				const item = agendaNav.selectedItem;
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
			}
		},
		{ when: () => agendaNav.selectedItem !== null }
	);

	let nextScheduledId = $derived(
		filteredScheduled.find(
			(i) =>
				!i.completed &&
				i.dayOffsetMinutes !== null &&
				i.dayOffsetMinutes >= data.today.dayCycle.currentDayOffsetMinutes
		)?.id ??
			filteredScheduled[0]?.id ??
			null
	);

	let hasActiveFilters = $derived(
		searchQuery.trim() !== '' ||
			selectedCategoryId !== 'all' ||
			selectedFocusLevels.length > 0 ||
			selectedTagId !== 'all' ||
			selectedGroupFilterId !== null
	);

	function clearFilters() {
		searchQuery = '';
		selectedCategoryId = 'all';
		selectedFocusLevels = [];
		selectedTagId = 'all';
		selectedGroupFilterId = null;
	}

	// Quick Start: show favorites if user has starred any, otherwise top 5 activities
	let displayedQuickActivities = $derived.by(() => {
		const base = data.today.hasFavoriteActivities
			? data.today.quickActivities.filter((a) => a.isFavorite)
			: data.today.quickActivities.slice(0, 5);
		const q = searchQuery.trim().toLowerCase();
		return base.filter((a) => {
			if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(a.focusLevel)) {
				return false;
			}
			if (selectedCategoryId !== 'all' && a.categoryId !== selectedCategoryId) return false;
			if (selectedTagId !== 'all' && !a.tags.some((t) => t.id === selectedTagId)) return false;
			if (q) {
				const hay =
					`${a.name} ${a.categoryName ?? ''} ${a.tags.map((t) => t.name).join(' ')}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let filteredRoutineGroups = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return data.today.dueSessionGroups.filter((g) => {
			if (selectedCategoryId !== 'all' && g.categoryId !== selectedCategoryId) return false;
			if (q) {
				const hay =
					`${g.sessionGroup} ${g.categoryName ?? ''} ${g.dueRoutines.map((r) => r.name).join(' ')}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let activeGroupFilterName = $derived(
		selectedGroupFilterId
			? (data.today.dueSessionGroups.find((g) => g.groupId === selectedGroupFilterId)
					?.sessionGroup ?? null)
			: null
	);

	async function runOptimisticAgendaMutation(
		item: TodayAgendaItem,
		mutate: () => Promise<boolean>,
		onSuccessToast: () => void,
		errorMessage: string
	) {
		if (pendingAgendaIds.has(item.id)) return;
		pendingAgendaIds.add(item.id);
		try {
			const ok = await mutate();
			if (ok) {
				await invalidateAll();
				onSuccessToast();
			} else {
				toast.error(errorMessage);
			}
		} catch {
			toast.error(errorMessage);
		} finally {
			pendingAgendaIds.delete(item.id);
		}
	}

	// Handlers
	function handleCompleteItem(item: TodayAgendaItem) {
		if (item.kind === 'ROUTINE' && item.routineId) {
			const routineId = item.routineId;
			void runOptimisticAgendaMutation(
				item,
				() => postJson(`/api/routines/${routineId}/complete`),
				() =>
					toastWithUndo(
						m.routines_completed_toast({ name: item.title }),
						() => postJson(`/api/routines/${routineId}/undo`),
						{
							undoSuccessMessage: m.routines_undid_toast({ name: item.title })
						}
					),
				m.routines_complete_error()
			);
		} else if (item.kind === 'TODO' && item.todoId) {
			const todoId = item.todoId;
			const wasDone = item.completed;
			void runOptimisticAgendaMutation(
				item,
				() => postJson(`/api/todos/${todoId}/toggle`),
				() =>
					toastWithUndo(
						wasDone
							? m.todos_reopened_toast({ title: item.title })
							: m.todos_completed_toast({ title: item.title }),
						() => postJson(`/api/todos/${todoId}/toggle`),
						{
							undoSuccessMessage: wasDone
								? m.todos_marked_done_again_toast({ title: item.title })
								: m.todos_reopened_toast({ title: item.title })
						}
					),
				m.todos_update_error()
			);
		} else if (item.kind === 'PLAN' && item.planItemId) {
			const planItemId = item.planItemId;
			const wasDone = item.completed;
			void runOptimisticAgendaMutation(
				item,
				() => postJson(`/api/plan-items/${planItemId}/toggle`),
				() =>
					toastWithUndo(
						wasDone
							? m.todos_reopened_toast({ title: item.title })
							: m.todos_completed_toast({ title: item.title }),
						() => postJson(`/api/plan-items/${planItemId}/toggle`),
						{
							undoSuccessMessage: wasDone
								? m.todos_marked_done_again_toast({ title: item.title })
								: m.todos_reopened_toast({ title: item.title })
						}
					),
				m.today_update_item_error()
			);
		}
	}

	function handleOpenLogDuration(item: TodayAgendaItem) {
		logDurationTarget = item;
		logDurationMinutes = item.estimatedMinutes ?? 10;
		logDurationNotes = '';
	}

	function submitLogDuration() {
		if (!logDurationTarget?.routineId) return;
		const target = logDurationTarget;
		const routineId = target.routineId!;
		const actualDurationSeconds = Math.max(1, Math.round(logDurationMinutes)) * 60;
		const notes = logDurationNotes.trim() || null;
		logDurationTarget = null;
		void runOptimisticAgendaMutation(
			target,
			() =>
				postJson(`/api/routines/${routineId}/complete`, {
					actualDurationSeconds,
					notes
				}),
			() =>
				toastWithUndo(
					m.routines_completed_toast({ name: target.title }),
					() => postJson(`/api/routines/${routineId}/undo`),
					{
						undoSuccessMessage: m.routines_undid_toast({ name: target.title })
					}
				),
			m.routines_complete_error()
		);
	}

	function handleOpenRoutineTimer(item: TodayAgendaItem) {
		if (!item.routine) return;
		routineTimer.openForRoutine(item.routine);
	}

	function handleRunGroup(groupId: string) {
		const summary = data.today.dueSessionGroups.find((g) => g.groupId === groupId);
		if (!summary || summary.dueRoutines.length === 0) {
			toast(m.today_no_due_in_group());
			return;
		}
		runnerSession = summary;
		runnerOpen = true;
	}

	function handleOpenChangeTime(item: TodayAgendaItem) {
		changeTimeTarget = item;
		changeTimeValue = item.time ?? '';
	}

	async function submitChangeTime() {
		if (!changeTimeTarget) return;
		const target = changeTimeTarget;
		const prevTime = target.time;
		const nextTime = changeTimeValue.trim() || null;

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
			changeTimeTarget = null;
			await invalidateAll();
			toastWithUndo(
				nextTime
					? m.today_moved_time_toast({ title: target.title, time: nextTime })
					: m.today_removed_time_toast({ title: target.title }),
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

	async function rescheduleItemToDate(
		item: TodayAgendaItem,
		targetDate: string,
		isTomorrow = false
	) {
		if (item.kind === 'ROUTINE' && item.routineId) {
			const routineId = item.routineId;
			postponeDateTarget = null;
			await runOptimisticAgendaMutation(
				item,
				() => postFormAction('?/postpone', { id: routineId, untilDate: targetDate }),
				() =>
					toastWithUndo(
						targetDate === addDays(data.today.todayStr, 1)
							? m.routines_postponed_tomorrow_toast({ name: item.title })
							: m.routines_postponed_date_toast({ name: item.title, date: targetDate }),
						() => postJson(`/api/routines/${routineId}/clear-schedule`),
						{ undoSuccessMessage: m.routines_restored_today_toast({ name: item.title }) }
					),
				m.routines_postpone_error()
			);
			return;
		}

		if (item.kind === 'TODO' && item.todoId) {
			const todoId = item.todoId;
			const prevDate = item.plannedDate;
			postponeDateTarget = null;
			await runOptimisticAgendaMutation(
				item,
				() => postJson(`/api/todos/${todoId}/reschedule`, { plannedDate: targetDate }),
				() =>
					toastWithUndo(
						isTomorrow
							? m.common_moved_tomorrow_toast({ title: item.title })
							: m.common_moved_date_toast({ title: item.title, date: targetDate }),
						() => postJson(`/api/todos/${todoId}/reschedule`, { plannedDate: prevDate }),
						{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
					),
				m.todos_reschedule_error()
			);
			return;
		}

		if (item.kind === 'PLAN' && item.planItemId) {
			const planItemId = item.planItemId;
			const prevDate = item.plannedDate ?? data.today.todayStr;
			postponeDateTarget = null;
			await runOptimisticAgendaMutation(
				item,
				() => postJson(`/api/plan-items/${planItemId}/reschedule`, { date: targetDate }),
				() =>
					toastWithUndo(
						isTomorrow
							? m.common_moved_tomorrow_toast({ title: item.title })
							: m.common_moved_date_toast({ title: item.title, date: targetDate }),
						() => postJson(`/api/plan-items/${planItemId}/reschedule`, { date: prevDate }),
						{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
					),
				m.common_reschedule_item_error()
			);
		}
	}

	function handlePostponeTomorrow(item: TodayAgendaItem) {
		void rescheduleItemToDate(item, addDays(data.today.todayStr, 1), true);
	}

	function handleOpenPostponeDate(item: TodayAgendaItem) {
		postponeDateTarget = item;
		postponeDateValue = '';
	}

	function handleSkipRoutine(item: TodayAgendaItem) {
		if (!item.routineId) return;
		const routineId = item.routineId;
		void runOptimisticAgendaMutation(
			item,
			() => postFormAction('?/skip', { id: routineId }),
			() =>
				toastWithUndo(
					m.routines_skipped_toast({ name: item.title }),
					() => postJson(`/api/routines/${routineId}/clear-schedule`),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				),
			m.routines_skip_error()
		);
	}

	async function undoRoutineCompletion(routineId: string, routineName: string) {
		const ok = await postJson(`/api/routines/${routineId}/undo`);
		if (ok) {
			await invalidateAll();
			toast(m.routines_undid_toast({ name: routineName }));
		} else {
			toast.error(m.routines_undo_error());
		}
	}

	async function reopenTodo(todoId: string, todoTitle: string) {
		const ok = await postJson(`/api/todos/${todoId}/toggle`);
		if (ok) {
			await invalidateAll();
			toast(m.todos_reopened_toast({ title: todoTitle }));
		} else {
			toast.error(m.todos_reopen_error());
		}
	}

	let deletePlanForm: HTMLFormElement | undefined = $state();
	let deletePlanId = $state('');
	let deletePlanTitle = $state('');

	function handleDeletePlanItem(item: TodayAgendaItem) {
		if (!item.planItemId) return;
		deletePlanId = item.planItemId;
		deletePlanTitle = item.title;
		queueMicrotask(() => deletePlanForm?.requestSubmit());
	}

	async function toggleQuickFavorite(act: QuickStartActivityView) {
		const res = await fetch(`/api/activities/${act.id}/favorite`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{}'
		});
		if (res.ok) {
			const json = await res.json().catch(() => ({}));
			toast(
				json.isFavorite
					? m.activities_pinned_toast({ name: act.name })
					: m.activities_unpinned_toast({ name: act.name })
			);
			await invalidateAll();
		} else {
			toast.error(m.activities_favorite_error());
		}
	}
</script>

<svelte:head>
	<title>{m.today_title()} · {m.app_name()}</title>
</svelte:head>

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
	<DailyBudgetCard
		formattedDate={formattedToday}
		isAfterMidnightNow={data.today.dayCycle.isAfterMidnightNow}
		rolloverHHMM={data.today.dayCycle.rolloverHHMM}
		budget={data.today.budget}
		wakeTime={data.today.schedule.wakeTime}
		bedTime={data.today.schedule.bedTime}
		onOpenSchedule={() => (scheduleDialogOpen = true)}
		onOpenSleep={() => (sleepDialogOpen = true)}
	/>

	{#if !data.today.sleep.todayLog}
		<Alert.Root class="pr-28">
			<Moon class="size-4 text-indigo-500" />
			<Alert.Title>{m.today_sleep_prompt_title()}</Alert.Title>
			<Alert.Description>
				{m.today_sleep_prompt_desc()}
			</Alert.Description>
			<Alert.Action>
				<Button size="sm" variant="outline" onclick={() => (sleepDialogOpen = true)}>
					{m.sleep_log()}
				</Button>
			</Alert.Action>
		</Alert.Root>
	{/if}

	<ActiveSessionsStrip sessions={data.today.activeSessions} />

	<!-- Unified Search & Filter Bar -->
	<FilterBar
		bind:search={searchQuery}
		searchPlaceholder={m.today_search_placeholder()}
		categories={data.today.categories}
		bind:selectedCategoryId
		tags={data.today.tags}
		bind:selectedTagId
		bind:selectedFocusLevels
		activeGroupBadgeName={activeGroupFilterName}
		onClearGroupBadge={() => (selectedGroupFilterId = null)}
		{hasActiveFilters}
		onReset={clearFilters}
	/>

	<div class="grid gap-8 lg:grid-cols-3">
		<!-- Main Column: Unified deduplicated Today Agenda -->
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
					<CheckCircle2 class="size-7 text-emerald-500" />
					<p class="text-sm font-medium">
						{hasActiveFilters
							? m.tomorrow_empty_filtered_title()
							: m.dashboard_today_routines_empty()}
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
						<div class="flex items-center justify-between">
							<h2 class="text-sm font-semibold tracking-tight">
								{m.today_scheduled_heading({ count: String(filteredScheduled.length) })}
							</h2>
							{#if data.today.agendaScheduled.length > 0}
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

						<div class="border-t">
							{#each filteredScheduled as item, schedIdx (item.id)}
								<TodayAgendaRow
									{item}
									isNext={item.id === nextScheduledId}
									showTimeColumn={true}
									selected={agendaNav.isSelected(item.id)}
									onSelect={() => agendaNav.select(item.id)}
									isSwapSource={swapSource?.id === item.id}
									swapModeActive={swapSource !== null}
									canMoveUp={schedIdx > 0}
									canMoveDown={schedIdx < filteredScheduled.length - 1}
									onMoveUp={(i) => handleMoveScheduled(i, -1)}
									onMoveDown={(i) => handleMoveScheduled(i, 1)}
									onStartSwap={(target) => (swapSource = target)}
									onSwapWith={handleCompleteSwap}
									onToggleAllowOverlap={handleToggleAllowOverlap}
									onCompleteItem={handleCompleteItem}
									onLogDuration={handleOpenLogDuration}
									onOpenRoutineTimer={handleOpenRoutineTimer}
									onStartCountdown={handleStartAgendaCountdown}
									onRunGroup={handleRunGroup}
									onChangeTime={handleOpenChangeTime}
									onPostponeTomorrow={handlePostponeTomorrow}
									onPostponeDate={handleOpenPostponeDate}
									onSkipRoutine={handleSkipRoutine}
									onDeletePlanItem={handleDeletePlanItem}
								/>
							{/each}
						</div>
					</section>
				{/if}

				{#if filteredFlexible.length > 0}
					<section class="space-y-2">
						<div class="flex items-center justify-between">
							<h2 class="text-sm font-semibold tracking-tight">
								{m.today_anytime_heading({ count: String(filteredFlexible.length) })}
							</h2>
							<span class="text-xs text-muted-foreground">
								{m.today_anytime_hint()}
							</span>
						</div>

						<div class="border-t">
							{#each filteredFlexible as item (item.id)}
								<TodayAgendaRow
									{item}
									showTimeColumn={false}
									selected={agendaNav.isSelected(item.id)}
									onSelect={() => agendaNav.select(item.id)}
									isSwapSource={swapSource?.id === item.id}
									swapModeActive={swapSource !== null}
									onStartSwap={(target) => (swapSource = target)}
									onSwapWith={handleCompleteSwap}
									onToggleAllowOverlap={handleToggleAllowOverlap}
									onCompleteItem={handleCompleteItem}
									onLogDuration={handleOpenLogDuration}
									onOpenRoutineTimer={handleOpenRoutineTimer}
									onStartCountdown={handleStartAgendaCountdown}
									onRunGroup={handleRunGroup}
									onChangeTime={handleOpenChangeTime}
									onPostponeTomorrow={handlePostponeTomorrow}
									onPostponeDate={handleOpenPostponeDate}
									onSkipRoutine={handleSkipRoutine}
									onDeletePlanItem={handleDeletePlanItem}
								/>
							{/each}
						</div>
					</section>
				{/if}
			{/if}

			<TodayCompletedSection
				completedRoutines={data.today.completedRoutinesToday}
				completedTodos={data.today.completedTodosToday}
				onUndoRoutine={undoRoutineCompletion}
				onReopenTodo={reopenTodo}
			/>
		</div>

		<!-- Right Sidebar: Customizable Quick Start + Routine Groups -->
		<aside class="space-y-6">
			<TodayQuickStartCard
				activities={displayedQuickActivities}
				hasFavoriteActivities={data.today.hasFavoriteActivities}
				totalQuickActivitiesCount={data.today.quickActivities.length}
				onToggleFavorite={toggleQuickFavorite}
			/>

			<TodayRoutineGroupsSidebar
				groups={filteredRoutineGroups}
				standaloneUpcomingSoonRoutines={data.today.standaloneUpcomingSoonRoutines}
				{selectedGroupFilterId}
				onSelectGroupFilter={(id) => (selectedGroupFilterId = id)}
				onRunGroup={handleRunGroup}
			/>
		</aside>
	</div>
</div>

<LogRoutineDurationDialog
	open={logDurationTarget !== null}
	title={logDurationTarget?.title ?? ''}
	bind:minutes={logDurationMinutes}
	bind:notes={logDurationNotes}
	onSubmit={submitLogDuration}
	onClose={() => (logDurationTarget = null)}
/>

<TimePromptDialog
	open={changeTimeTarget !== null}
	title={m.today_set_time_title({ title: changeTimeTarget?.title ?? '' })}
	description={m.today_set_time_desc()}
	submitLabel={m.picker_save_time()}
	bind:value={changeTimeValue}
	cascadeItems={allSchedulableToday}
	cascadeTargetRowId={changeTimeTarget?.id ?? null}
	rolloverMinutes={data.today.dayCycle.rolloverMinutes}
	onSubmit={submitChangeTime}
	onSubmitCascade={handleSubmitCascade}
	onClose={() => (changeTimeTarget = null)}
/>

<ReflowDayDialog
	open={reflowDialogOpen}
	description={m.schedule_reflow_desc_today()}
	items={allSchedulableToday}
	defaultStartTime={getRoundedNowHm()}
	rolloverMinutes={data.today.dayCycle.rolloverMinutes}
	onSubmit={handleSubmitReflow}
	onClose={() => (reflowDialogOpen = false)}
/>

<DatePromptDialog
	open={postponeDateTarget !== null}
	title={m.today_postpone_title({ title: postponeDateTarget?.title ?? '' })}
	description={m.today_postpone_desc()}
	bind:value={postponeDateValue}
	onSubmit={() => {
		if (postponeDateTarget && postponeDateValue) {
			return rescheduleItemToDate(postponeDateTarget, postponeDateValue, false);
		}
	}}
	onClose={() => (postponeDateTarget = null)}
/>

<SessionRunnerDialog
	bind:open={runnerOpen}
	session={runnerSession}
	onClose={() => {
		runnerOpen = false;
		runnerSession = null;
	}}
/>

<SleepLogDialog
	bind:open={sleepDialogOpen}
	dateStr={data.today.todayStr}
	defaultBedTime={data.today.schedule.bedTime}
	defaultWakeTime={data.today.schedule.wakeTime}
	existing={data.today.sleep.todayLog}
	onClose={() => (sleepDialogOpen = false)}
/>

<ScheduleSettingsDialog
	bind:open={scheduleDialogOpen}
	currentWakeTime={data.today.schedule.wakeTime}
	currentBedTime={data.today.schedule.bedTime}
	currentSleepTargetMinutes={data.today.schedule.sleepTargetMinutes}
	onClose={() => (scheduleDialogOpen = false)}
/>
