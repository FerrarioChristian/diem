<script lang="ts">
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
	import { deleteJson, patchJson, postJson, toastWithUndo } from '#lib/client/toast.js';
	import { rescheduleItemTime } from '#lib/client/schedule-actions.js';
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
			const routineId = item.rawRoutine.routineId;
			if (targetDate > item.date) {
				const ok = await postJson(`/api/routines/${routineId}/postpone`, {
					untilDate: targetDate
				});
				if (ok) {
					await invalidateAll();
					toastWithUndo(
						m.routines_postponed_date_toast({ name: item.title, date: targetDate }),
						() => postJson(`/api/routines/${routineId}/clear-schedule`),
						{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: item.title }) }
					);
				}
			} else {
				const ok = await postJson(`/api/routines/${routineId}/pull`, {
					targetDate
				});
				if (ok) {
					await invalidateAll();
					toastWithUndo(
						m.common_moved_date_toast({ title: item.title, date: targetDate }),
						() => postJson(`/api/routines/${routineId}/clear-schedule`),
						{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: item.title }) }
					);
				}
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
		const resolved =
			target.kind === 'ROUTINE' && target.rawRoutine
				? { kind: 'ROUTINE' as const, entityId: target.rawRoutine.routineId }
				: target.kind === 'TODO' && target.rawTodo
					? { kind: 'TODO' as const, entityId: target.rawTodo.id }
					: (target.kind === 'WORK_BLOCK' || target.kind === 'EVENT') && target.planItemId
						? { kind: 'PLAN' as const, entityId: target.planItemId }
						: null;
		if (!resolved) return;

		const nextTime = changeTimeValue.trim() || null;
		const ok = await rescheduleItemTime({
			kind: resolved.kind,
			entityId: resolved.entityId,
			prevTime: target.time,
			nextTime,
			setMessage: m.tomorrow_scheduled_at_toast({ title: target.title, time: nextTime ?? '' }),
			clearedMessage: m.calendar_cleared_time_toast({ title: target.title }),
			restoredMessage: m.calendar_restored_time_toast({ title: target.title }),
			errorMessage: m.calendar_update_time_error()
		});
		if (ok) changeTimeTarget = null;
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

	async function handleSkipRoutine(item: UnifiedCalendarItem) {
		if (!item.rawRoutine) return;
		const routineId = item.rawRoutine.routineId;
		const ok = await postJson(`/api/routines/${routineId}/skip`, {
			targetDate: item.date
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

	async function handleDeletePlanItem(item: UnifiedCalendarItem) {
		if (!item.planItemId) return;
		const ok = await deleteJson(`/api/plan-items/${item.planItemId}`);
		if (ok) {
			toast(m.common_removed_toast({ title: item.title }));
			await invalidateAll();
		}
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

	async function handleDropBlock(
		item: UnifiedCalendarItem,
		targetDate: string,
		targetTime: string
	) {
		const prevDate = item.date;
		const prevTime = item.time;
		if (prevDate === targetDate && prevTime === targetTime) return;

		if ((item.kind === 'WORK_BLOCK' || item.kind === 'EVENT') && item.planItemId) {
			const id = item.planItemId;
			const ok = await postJson(`/api/plan-items/${id}/reschedule`, {
				date: targetDate,
				startTime: targetTime
			});
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					targetDate === prevDate
						? m.tomorrow_scheduled_at_toast({ title: item.title, time: targetTime })
						: m.calendar_moved_date_time_toast({
								title: item.title,
								date: targetDate,
								time: targetTime
							}),
					() =>
						postJson(`/api/plan-items/${id}/reschedule`, {
							date: prevDate,
							startTime: prevTime
						}),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_move_error());
			}
			return;
		}

		if (item.kind === 'TODO' && item.rawTodo) {
			const id = item.rawTodo.id;
			const ok = await postJson(`/api/todos/${id}/reschedule`, {
				plannedDate: targetDate,
				preferredTime: targetTime
			});
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					targetDate === prevDate
						? m.tomorrow_scheduled_at_toast({ title: item.title, time: targetTime })
						: m.calendar_moved_date_time_toast({
								title: item.title,
								date: targetDate,
								time: targetTime
							}),
					() =>
						postJson(`/api/todos/${id}/reschedule`, {
							plannedDate: prevDate,
							preferredTime: prevTime
						}),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.todos_move_error());
			}
			return;
		}

		if (item.kind === 'ROUTINE' && item.rawRoutine) {
			const routineId = item.rawRoutine.routineId;
			const dateChanged = targetDate !== prevDate;
			const timeChanged = targetTime !== prevTime;

			let ok = true;
			if (timeChanged) {
				ok = await postJson(`/api/routines/${routineId}/reschedule-time`, {
					preferredTime: targetTime
				});
			}
			if (ok && dateChanged) {
				ok =
					targetDate > prevDate
						? await postJson(`/api/routines/${routineId}/postpone`, { untilDate: targetDate })
						: await postJson(`/api/routines/${routineId}/pull`, { targetDate });
			}

			if (ok) {
				await invalidateAll();
				toastWithUndo(
					dateChanged
						? m.calendar_moved_date_time_toast({
								title: item.title,
								date: targetDate,
								time: targetTime
							})
						: m.tomorrow_scheduled_at_toast({ title: item.title, time: targetTime }),
					async () => {
						let undoOk = true;
						if (timeChanged) {
							undoOk = await postJson(`/api/routines/${routineId}/reschedule-time`, {
								preferredTime: prevTime
							});
						}
						if (undoOk && dateChanged) {
							undoOk = await postJson(`/api/routines/${routineId}/clear-schedule`);
						}
						return undoOk;
					},
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_move_error());
			}
		}
	}

	async function handleResizeBlock(item: UnifiedCalendarItem, nextMinutes: number) {
		const prevMinutes = item.durationMinutes;
		const mins = Math.max(15, Math.min(720, Math.round(nextMinutes)));
		if (prevMinutes === mins) return;

		if ((item.kind === 'WORK_BLOCK' || item.kind === 'EVENT') && item.planItemId) {
			const id = item.planItemId;
			const ok = await postJson(`/api/plan-items/${id}/reschedule`, { plannedMinutes: mins });
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_updated_duration_toast({ title: item.title, minutes: String(mins) }),
					() => postJson(`/api/plan-items/${id}/reschedule`, { plannedMinutes: prevMinutes }),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_update_duration_error());
			}
			return;
		}

		if (item.kind === 'TODO' && item.rawTodo) {
			const id = item.rawTodo.id;
			const ok = await postJson(`/api/todos/${id}/reschedule`, { estimatedMinutes: mins });
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_updated_duration_toast({ title: item.title, minutes: String(mins) }),
					() => postJson(`/api/todos/${id}/reschedule`, { estimatedMinutes: prevMinutes }),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_update_duration_error());
			}
			return;
		}

		if (item.kind === 'ROUTINE' && item.rawRoutine) {
			const routineId = item.rawRoutine.routineId;
			const safeMins = Math.min(360, mins);
			const ok = await patchJson(`/api/routines/${routineId}/estimate`, {
				estimatedMinutes: safeMins
			});
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.common_updated_duration_toast({ title: item.title, minutes: String(safeMins) }),
					() =>
						patchJson(`/api/routines/${routineId}/estimate`, {
							estimatedMinutes: prevMinutes ?? 15
						}),
					{ undoSuccessMessage: m.common_restored_toast({ title: item.title }) }
				);
			} else {
				toast.error(m.calendar_update_duration_error());
			}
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
			onDropBlock={handleDropBlock}
			onResizeBlock={handleResizeBlock}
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
