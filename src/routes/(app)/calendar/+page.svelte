<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import TimePromptDialog from '#lib/components/shared/TimePromptDialog.svelte';
	import DurationPromptDialog from '#lib/components/shared/DurationPromptDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import CalendarKpiStrip from '#lib/components/calendar/CalendarKpiStrip.svelte';
	import CalendarToolbar from '#lib/components/calendar/CalendarToolbar.svelte';
	import CalendarMonthGrid from '#lib/components/calendar/CalendarMonthGrid.svelte';
	import CalendarWeekGrid from '#lib/components/calendar/CalendarWeekGrid.svelte';
	import DayAgendaSheet from '#lib/components/calendar/DayAgendaSheet.svelte';
	import PlanItemDialog, {
		type PlanItemFormData
	} from '#lib/components/calendar/PlanItemDialog.svelte';
	import {
		type CalendarTypeFilter,
		type UnifiedCalendarItem
	} from '#lib/components/calendar/calendar-layout.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import { addDays } from '#lib/utils/date.js';
	import { patchJson, postJson, toastWithUndo } from '#lib/client/toast.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let selectedDateStr = $state<string | null>(null);
	let sheetOpen = $state(false);
	let planDialogOpen = $state(false);
	let planDefaultDate = $state('');
	let planDefaultStartTime = $state('');
	let planDefaultMode = $state<'WORK_BLOCK' | 'TODO' | 'EVENT'>('WORK_BLOCK');
	let editingPlan = $state<PlanItemFormData | null>(null);

	// Toolbar filter state
	let searchQuery = $state('');
	let selectedType = $state<CalendarTypeFilter>('all');
	let selectedCategoryId = $state('all');
	let showRoutines = $state(true);

	// Shared inline dialog targets
	let changeTimeTarget = $state<UnifiedCalendarItem | null>(null);
	let changeTimeValue = $state('');

	let editDurationTarget = $state<UnifiedCalendarItem | null>(null);
	let editDurationMinutes = $state(30);

	let moveDateTarget = $state<UnifiedCalendarItem | null>(null);
	let moveDateValue = $state('');

	// Hidden progressive forms for routine actions
	let postponeRoutineForm: HTMLFormElement | undefined = $state();
	let postponeRoutineId = $state('');
	let postponeRoutineTitle = $state('');
	let postponeRoutineDate = $state('');

	let pullRoutineForm: HTMLFormElement | undefined = $state();
	let pullRoutineId = $state('');
	let pullRoutineTitle = $state('');
	let pullRoutineDate = $state('');

	let skipRoutineForm: HTMLFormElement | undefined = $state();
	let skipRoutineId = $state('');
	let skipRoutineTitle = $state('');
	let skipRoutineDate = $state('');

	let deletePlanForm: HTMLFormElement | undefined = $state();
	let deletePlanId = $state('');
	let deletePlanTitle = $state('');

	// Keep the open DayAgendaSheet automatically fresh whenever `data.calendar` updates after actions
	let selectedDay = $derived(
		selectedDateStr ? (data.calendar.days.find((d) => d.date === selectedDateStr) ?? null) : null
	);

	let filters = $derived({
		searchQuery,
		selectedType,
		selectedCategoryId,
		showRoutines
	});

	function resetFilters() {
		searchQuery = '';
		selectedType = 'all';
		selectedCategoryId = 'all';
		showRoutines = true;
	}

	function openDay(dateStr: string) {
		selectedDateStr = dateStr;
		sheetOpen = true;
	}

	function openCreatePlan(
		dateStr: string,
		startTime: string = '',
		mode: 'WORK_BLOCK' | 'TODO' | 'EVENT' = 'WORK_BLOCK'
	) {
		editingPlan = null;
		planDefaultDate = dateStr;
		planDefaultStartTime = startTime;
		planDefaultMode = mode;
		planDialogOpen = true;
	}

	useShortcuts({
		'calendar.prev': () => {
			void goto(`/calendar?view=${data.calendar.view}&date=${data.calendar.prevDate}`);
		},
		'calendar.next': () => {
			void goto(`/calendar?view=${data.calendar.view}&date=${data.calendar.nextDate}`);
		},
		'calendar.today': () => {
			void goto(`/calendar?view=${data.calendar.view}&date=${data.calendar.todayStr}`);
		},
		'calendar.viewWeek': () => {
			void goto(`/calendar?view=week&date=${data.calendar.anchorDate}`);
		},
		'calendar.viewMonth': () => {
			void goto(`/calendar?view=month&date=${data.calendar.anchorDate}`);
		},
		'page.create': {
			run: () => openCreatePlan(data.calendar.todayStr),
			label: () => m.calendar_new_item()
		}
	});

	function handleEditPlanItem(item: UnifiedCalendarItem) {
		if (item.kind === 'WORK_BLOCK' && item.rawWorkBlock) {
			const wt = item.rawWorkBlock;
			editingPlan = {
				id: wt.id,
				date: wt.date,
				title: wt.title,
				itemType: 'WORK_TARGET',
				plannedMinutes: wt.plannedMinutes,
				startTime: wt.startTime,
				activityId: wt.activityId,
				notes: wt.notes
			};
			planDefaultDate = wt.date;
			planDefaultStartTime = '';
			planDialogOpen = true;
		} else if (item.kind === 'EVENT' && item.rawEvent) {
			const ev = item.rawEvent;
			editingPlan = {
				id: ev.id,
				date: ev.date,
				title: ev.title,
				itemType: 'EVENT',
				plannedMinutes: ev.plannedMinutes,
				categoryId: ev.categoryId,
				startTime: ev.startTime,
				notes: ev.notes
			};
			planDefaultDate = ev.date;
			planDefaultStartTime = '';
			planDialogOpen = true;
		}
	}

	async function moveItemToDate(item: UnifiedCalendarItem, targetDate: string) {
		if (item.date === targetDate) return;

		if (item.kind === 'TODO' && item.rawTodo) {
			const id = item.rawTodo.id;
			const fromDate = item.date;
			const ok = await postJson(`/api/todos/${id}/reschedule`, { plannedDate: targetDate });
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_moved_date_toast({ title: item.title, date: targetDate }),
					() => postJson(`/api/todos/${id}/reschedule`, { plannedDate: fromDate }),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.todos_move_error());
			}
			return;
		}

		if ((item.kind === 'WORK_BLOCK' || item.kind === 'EVENT') && item.planItemId) {
			const id = item.planItemId;
			const fromDate = item.date;
			const ok = await postJson(`/api/plan-items/${id}/reschedule`, { date: targetDate });
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_moved_date_toast({ title: item.title, date: targetDate }),
					() => postJson(`/api/plan-items/${id}/reschedule`, { date: fromDate }),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_move_error());
			}
			return;
		}

		if (item.kind === 'ROUTINE' && item.rawRoutine) {
			if (targetDate > item.date) {
				postponeRoutineId = item.rawRoutine.routineId;
				postponeRoutineTitle = item.title;
				postponeRoutineDate = targetDate;
				queueMicrotask(() => postponeRoutineForm?.requestSubmit());
			} else {
				pullRoutineId = item.rawRoutine.routineId;
				pullRoutineTitle = item.title;
				pullRoutineDate = targetDate;
				queueMicrotask(() => pullRoutineForm?.requestSubmit());
			}
		}
	}

	function handleOpenChangeTime(item: UnifiedCalendarItem) {
		changeTimeTarget = item;
		changeTimeValue = item.time ?? '';
	}

	async function submitChangeTime() {
		if (!changeTimeTarget) return;
		const target = changeTimeTarget;
		const prevTime = target.time;
		const nextTime = changeTimeValue.trim() || null;

		let ok = false;
		if (target.kind === 'ROUTINE' && target.rawRoutine) {
			ok = await postJson(`/api/routines/${target.rawRoutine.routineId}/reschedule-time`, {
				preferredTime: nextTime
			});
		} else if (target.kind === 'TODO' && target.rawTodo) {
			ok = await postJson(`/api/todos/${target.rawTodo.id}/reschedule`, {
				preferredTime: nextTime
			});
		} else if ((target.kind === 'WORK_BLOCK' || target.kind === 'EVENT') && target.planItemId) {
			ok = await postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
				startTime: nextTime
			});
		}

		if (ok) {
			changeTimeTarget = null;
			await invalidateAll();
			toastWithUndo(
				nextTime
					? m.tomorrow_scheduled_at_toast({ title: target.title, time: nextTime })
					: m.calendar_cleared_time_toast({ title: target.title }),
				() => {
					if (target.kind === 'ROUTINE' && target.rawRoutine) {
						return postJson(`/api/routines/${target.rawRoutine.routineId}/reschedule-time`, {
							preferredTime: prevTime
						});
					}
					if (target.kind === 'TODO' && target.rawTodo) {
						return postJson(`/api/todos/${target.rawTodo.id}/reschedule`, {
							preferredTime: prevTime
						});
					}
					return postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
						startTime: prevTime
					});
				},
				{ undoSuccessMessage: m.calendar_restored_time_toast({ title: target.title }) }
			);
		} else {
			toast.error(m.calendar_update_time_error());
		}
	}

	function handleOpenEditDuration(item: UnifiedCalendarItem) {
		editDurationTarget = item;
		editDurationMinutes = item.durationMinutes ?? 30;
	}

	async function submitEditDuration() {
		if (!editDurationTarget) return;
		const target = editDurationTarget;
		const mins = Math.max(1, Math.min(720, Math.round(Number(editDurationMinutes))));
		if (!Number.isFinite(mins)) return;

		let ok = false;
		if (target.kind === 'ROUTINE' && target.rawRoutine) {
			ok = await patchJson(`/api/routines/${target.rawRoutine.routineId}/estimate`, {
				estimatedMinutes: Math.min(360, mins)
			});
		} else if (target.kind === 'TODO' && target.rawTodo) {
			ok = await postJson(`/api/todos/${target.rawTodo.id}/reschedule`, {
				estimatedMinutes: mins
			});
		} else if ((target.kind === 'WORK_BLOCK' || target.kind === 'EVENT') && target.planItemId) {
			ok = await postJson(`/api/plan-items/${target.planItemId}/reschedule`, {
				plannedMinutes: mins
			});
		}

		if (ok) {
			editDurationTarget = null;
			await invalidateAll();
			toast(m.common_updated_duration_toast({ title: target.title, minutes: String(mins) }));
		} else {
			toast.error(m.calendar_update_duration_error());
		}
	}

	function handleOpenMoveToDate(item: UnifiedCalendarItem) {
		moveDateTarget = item;
		moveDateValue = addDays(item.date, 1);
	}

	async function handlePushPlusOne(item: UnifiedCalendarItem) {
		await moveItemToDate(item, addDays(item.date, 1));
	}

	async function handleUnplanTodo(item: UnifiedCalendarItem) {
		if (!item.rawTodo) return;
		const id = item.rawTodo.id;
		const prevDate = item.date;
		const ok = await postJson(`/api/todos/${id}/reschedule`, {
			plannedDate: null,
			preferredTime: null
		});
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.todos_moved_backlog_toast({ title: item.title }),
				() => postJson(`/api/todos/${id}/reschedule`, { plannedDate: prevDate }),
				{
					undoSuccessMessage: m.calendar_restored_date_toast({ title: item.title, date: prevDate })
				}
			);
		} else {
			toast.error(m.todos_unplan_error());
		}
	}

	function handleSkipRoutine(item: UnifiedCalendarItem) {
		if (!item.rawRoutine) return;
		skipRoutineId = item.rawRoutine.routineId;
		skipRoutineTitle = item.title;
		skipRoutineDate = item.date;
		queueMicrotask(() => skipRoutineForm?.requestSubmit());
	}

	function handleDeletePlanItem(item: UnifiedCalendarItem) {
		if (!item.planItemId) return;
		deletePlanId = item.planItemId;
		deletePlanTitle = item.title;
		queueMicrotask(() => deletePlanForm?.requestSubmit());
	}

	function handleOpenDetails(item: UnifiedCalendarItem) {
		if (item.kind === 'ROUTINE' && item.rawRoutine) {
			void goto(`/routines/${item.rawRoutine.routineId}`);
		} else if (item.kind === 'TODO' && item.rawTodo) {
			void goto(`/activities/${item.rawTodo.activityId}/todos/${item.rawTodo.id}`);
		} else if (item.activityId) {
			void goto(`/activities/${item.activityId}`);
		}
	}

	async function handlePlanBacklogTodo(todo: ActivityTodoView, dateStr: string) {
		const ok = await postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: dateStr });
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.calendar_planned_for_toast({ title: todo.title, date: dateStr }),
				() => postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: null }),
				{ undoSuccessMessage: m.todos_moved_backlog_toast({ title: todo.title }) }
			);
		} else {
			toast.error(m.todos_plan_error());
		}
	}
</script>

<svelte:head>
	<title>{m.calendar_title()} · {m.app_name()}</title>
</svelte:head>

<!-- Hidden progressive forms -->
<form
	bind:this={postponeRoutineForm}
	method="POST"
	action="?/postponeRoutine"
	class="hidden"
	use:enhance={() => {
		const id = postponeRoutineId;
		const title = postponeRoutineTitle;
		const until = postponeRoutineDate;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.routines_postponed_date_toast({ name: title, date: until }),
					() => postJson(`/api/routines/${id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: title }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={postponeRoutineId} />
	<input type="hidden" name="untilDate" value={postponeRoutineDate} />
</form>

<form
	bind:this={pullRoutineForm}
	method="POST"
	action="?/pullRoutine"
	class="hidden"
	use:enhance={() => {
		const id = pullRoutineId;
		const title = pullRoutineTitle;
		const target = pullRoutineDate;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.common_moved_date_toast({ title, date: target }),
					() => postJson(`/api/routines/${id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: title }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={pullRoutineId} />
	<input type="hidden" name="targetDate" value={pullRoutineDate} />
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
	<input type="hidden" name="targetDate" value={skipRoutineDate} />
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
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-xl font-semibold tracking-tight">{m.calendar_title()}</h1>
			<p class="text-sm text-muted-foreground">{m.calendar_subtitle()}</p>
		</div>
		<Button size="sm" onclick={() => openCreatePlan(data.calendar.todayStr)}>
			<Plus class="size-4" />
			{m.calendar_new_item()}
			<ShortcutHint
				id="page.create"
				variant="kbd"
				class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
			/>
		</Button>
	</div>

	<CalendarKpiStrip kpis={data.calendar.kpis} />

	<CalendarToolbar
		view={data.calendar.view}
		periodLabel={data.calendar.periodLabel}
		prevDate={data.calendar.prevDate}
		nextDate={data.calendar.nextDate}
		todayStr={data.calendar.todayStr}
		anchorDate={data.calendar.anchorDate}
		categories={data.categories}
		bind:searchQuery
		bind:selectedType
		bind:selectedCategoryId
		bind:showRoutines
		onResetFilters={resetFilters}
	/>

	{#if data.calendar.view === 'week'}
		<CalendarWeekGrid
			days={data.calendar.days}
			wakeTime={data.calendar.wakeTime}
			bedTime={data.calendar.bedTime}
			{filters}
			onSelectDay={(d) => openDay(d.date)}
			onAddForDate={(dateStr, startTime, mode) => openCreatePlan(dateStr, startTime, mode)}
			onEditPlanItem={handleEditPlanItem}
			onChangeTime={handleOpenChangeTime}
			onEditDuration={handleOpenEditDuration}
			onMoveToDate={handleOpenMoveToDate}
			onPushPlusOne={handlePushPlusOne}
			onUnplanTodo={handleUnplanTodo}
			onSkipRoutine={handleSkipRoutine}
			onDeletePlanItem={handleDeletePlanItem}
			onOpenDetails={handleOpenDetails}
		/>
	{:else}
		<CalendarMonthGrid
			days={data.calendar.days}
			{filters}
			onSelectDay={(d) => openDay(d.date)}
			onAddForDate={(dateStr) => openCreatePlan(dateStr)}
		/>
	{/if}
</div>

<DayAgendaSheet
	bind:open={sheetOpen}
	day={selectedDay}
	todayStr={data.calendar.todayStr}
	tomorrowStr={data.calendar.tomorrowStr}
	backlogTodos={data.backlogTodos}
	onAddPlan={(dateStr) => openCreatePlan(dateStr)}
	onPlanBacklogTodo={handlePlanBacklogTodo}
	onEditPlanItem={handleEditPlanItem}
	onChangeTime={handleOpenChangeTime}
	onEditDuration={handleOpenEditDuration}
	onMoveToDate={handleOpenMoveToDate}
	onPushPlusOne={handlePushPlusOne}
	onUnplanTodo={handleUnplanTodo}
	onSkipRoutine={handleSkipRoutine}
	onDeletePlanItem={handleDeletePlanItem}
	onOpenDetails={handleOpenDetails}
/>

<PlanItemDialog
	bind:open={planDialogOpen}
	defaultDate={planDefaultDate || data.calendar.todayStr}
	defaultStartTime={planDefaultStartTime}
	defaultMode={planDefaultMode}
	activities={data.activities}
	categories={data.categories}
	editing={editingPlan}
	onClose={() => {
		planDialogOpen = false;
		editingPlan = null;
	}}
/>

<!-- Inline Dialogs -->
<TimePromptDialog
	open={changeTimeTarget !== null}
	title={m.calendar_set_time_title({ title: changeTimeTarget?.title ?? '' })}
	description={m.calendar_set_time_desc()}
	label={m.calendar_start_time_label()}
	submitLabel={m.calendar_save_start_time()}
	bind:value={changeTimeValue}
	onSubmit={submitChangeTime}
	onClose={() => (changeTimeTarget = null)}
/>

<DurationPromptDialog
	open={editDurationTarget !== null}
	title={m.calendar_edit_duration_title({ title: editDurationTarget?.title ?? '' })}
	description={m.calendar_edit_duration_desc()}
	inputId="cal-edit-dur"
	bind:value={editDurationMinutes}
	onSubmit={submitEditDuration}
	onClose={() => (editDurationTarget = null)}
/>

<DatePromptDialog
	open={moveDateTarget !== null}
	title={m.calendar_move_title({ title: moveDateTarget?.title ?? '' })}
	description={m.calendar_move_desc()}
	bind:value={moveDateValue}
	onSubmit={async () => {
		if (moveDateTarget && moveDateValue) {
			const targetItem = moveDateTarget;
			const targetDate = moveDateValue;
			moveDateTarget = null;
			await moveItemToDate(targetItem, targetDate);
		}
	}}
	onClose={() => (moveDateTarget = null)}
/>
