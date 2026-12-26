import { goto, invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { deleteJson, postJson, toastWithUndo } from '#lib/client/toast.js';
import {
	applyScheduleChanges,
	moveScheduledItem,
	rescheduleItemTime,
	swapScheduledItems,
	toggleItemAllowOverlap
} from '#lib/client/schedule-actions.js';
import type { DailyPlanType } from '#lib/server/db/schema.js';
import type { SchedulableItem, ScheduleTimeChange } from '#lib/domain/schedule-reorder.js';
import { useShortcuts } from '#lib/stores/commands.svelte.js';
import * as m from '#lib/paraglide/messages.js';

export interface DayScheduleItem {
	id: string;
	kind: 'ROUTINE' | 'TODO' | 'PLAN';
	title: string;
	time: string | null;
	estimatedMinutes: number | null;
	allowOverlap: boolean;
	plannedDate: string | null;
	activityId: string | null;
	routineId?: string;
	todoId?: string;
	planItemId?: string;
	planItemType?: DailyPlanType;
	planType?: DailyPlanType;
}

export interface DayScheduleControllerOptions<T extends DayScheduleItem> {
	getAllItems: () => readonly T[];
	getFilteredScheduled: () => readonly T[];
	getRolloverMinutes: () => number;
	getDefaultDateStr: () => string;
	/** Date string that counts as "tomorrow" for toast wording. */
	getTomorrowDateStr: () => string;
	/** Optional optimistic wrapper (e.g. Today's pendingAgendaIds hide-while-mutating). */
	runMutation?: (
		item: T,
		mutate: () => Promise<boolean>,
		onSuccess: () => void,
		errorMsg: string
	) => Promise<void>;
	messages: {
		timeSet: (title: string, time: string) => string;
		timeCleared: (title: string) => string;
		timeRestored: (title: string) => string;
		routinePostponedTomorrow: (title: string) => string;
		routinePostponedDate: (title: string, date: string) => string;
		routineRestored: (title: string) => string;
		itemRestored: (title: string) => string;
	};
}

/**
 * Shared Svelte 5 Runes controller for Today and Tomorrow day schedules:
 * owns time-change, reflow, swap, overlap toggle, postpone-date, and plan-item deletion.
 */
export function createDayScheduleController<T extends DayScheduleItem>(
	opts: DayScheduleControllerOptions<T>
) {
	let swapSource = $state<T | null>(null);
	let reflowDialogOpen = $state(false);
	let changeTimeTarget = $state<T | null>(null);
	let changeTimeValue = $state('');
	let postponeTarget = $state<T | null>(null);
	let postponeDateValue = $state('');

	function getDetailHref(item: T): string | null {
		if (item.kind === 'ROUTINE' && item.routineId) return `/routines/${item.routineId}`;
		if (item.kind === 'TODO' && item.todoId && item.activityId) {
			return `/activities/${item.activityId}/todos/${item.todoId}`;
		}
		if (item.kind === 'PLAN' && item.activityId) return `/activities/${item.activityId}`;
		return null;
	}

	function toSchedulable(item: T): SchedulableItem | null {
		const entityId =
			item.kind === 'ROUTINE'
				? item.routineId
				: item.kind === 'TODO'
					? item.todoId
					: item.planItemId;
		if (!entityId) return null;
		const planKind = item.planItemType ?? item.planType;
		const isEvent = planKind === 'EVENT' || (item.kind === 'PLAN' && !item.activityId);
		return {
			rowId: item.id,
			kind: item.kind,
			entityId,
			title: item.title,
			time: item.time,
			estimatedMinutes: item.estimatedMinutes,
			isFixedByDefault: isEvent,
			allowOverlap: item.allowOverlap
		};
	}

	const allSchedulables = $derived(
		opts
			.getAllItems()
			.map(toSchedulable)
			.filter((x): x is SchedulableItem => x !== null)
	);

	const scheduledSchedulables = $derived(
		opts
			.getFilteredScheduled()
			.map(toSchedulable)
			.filter((x): x is SchedulableItem => x !== null)
	);

	async function runWithOptionalOptimism(
		item: T,
		mutate: () => Promise<boolean>,
		onSuccess: () => void,
		errorMsg: string
	) {
		if (opts.runMutation) {
			await opts.runMutation(item, mutate, onSuccess, errorMsg);
			return;
		}
		const ok = await mutate();
		if (ok) {
			await invalidateAll();
			onSuccess();
		} else {
			toast.error(errorMsg);
		}
	}

	async function moveScheduled(item: T, direction: -1 | 1) {
		await moveScheduledItem(
			scheduledSchedulables,
			item.id,
			item.title,
			direction,
			opts.getRolloverMinutes()
		);
	}

	function startSwap(item: T) {
		swapSource = item;
	}

	function cancelSwap() {
		swapSource = null;
	}

	async function completeSwap(target: T) {
		const source = swapSource;
		swapSource = null;
		if (!source || source.id === target.id) return;
		const a = toSchedulable(source);
		const b = toSchedulable(target);
		if (!a || !b) return;
		await swapScheduledItems(a, b, opts.getRolloverMinutes());
	}

	function toggleSwap(item: T) {
		if (swapSource) {
			if (swapSource.id === item.id) {
				swapSource = null;
			} else {
				void completeSwap(item);
			}
		} else {
			swapSource = item;
		}
	}

	function handleOpenOrSwap(item: T) {
		if (swapSource) {
			if (swapSource.id !== item.id) {
				void completeSwap(item);
			} else {
				swapSource = null;
			}
			return;
		}
		const href = getDetailHref(item);
		if (href) void goto(href);
	}

	async function toggleAllowOverlap(item: T) {
		const sched = toSchedulable(item);
		if (!sched) return;
		await toggleItemAllowOverlap(sched.kind, sched.entityId, !item.allowOverlap);
	}

	function openChangeTime(item: T) {
		changeTimeTarget = item;
		changeTimeValue = item.time ?? '';
	}

	function closeChangeTime() {
		changeTimeTarget = null;
	}

	async function updateTime(target: T, nextTime: string | null) {
		const sched = toSchedulable(target);
		if (!sched) return;
		const ok = await rescheduleItemTime({
			kind: sched.kind,
			entityId: sched.entityId,
			prevTime: sched.time,
			nextTime,
			setMessage: opts.messages.timeSet(sched.title, nextTime ?? ''),
			clearedMessage: opts.messages.timeCleared(sched.title),
			restoredMessage: opts.messages.timeRestored(sched.title)
		});
		if (ok && changeTimeTarget?.id === target.id) {
			changeTimeTarget = null;
		}
	}

	async function submitChangeTime() {
		if (!changeTimeTarget) return;
		await updateTime(changeTimeTarget, changeTimeValue.trim() || null);
	}

	async function submitCascade(changes: ScheduleTimeChange[]) {
		changeTimeTarget = null;
		await applyScheduleChanges(
			changes,
			m.schedule_cascaded_toast({ count: String(changes.length) })
		);
	}

	async function submitReflow(changes: ScheduleTimeChange[]) {
		reflowDialogOpen = false;
		await applyScheduleChanges(
			changes,
			m.schedule_cascaded_toast({ count: String(changes.length) })
		);
	}

	function openPostponeDate(item: T, defaultDate = '') {
		postponeTarget = item;
		postponeDateValue = defaultDate;
	}

	function closePostponeDate() {
		postponeTarget = null;
	}

	async function rescheduleToDate(item: T, targetDate: string, isTomorrow = false) {
		if (item.kind === 'ROUTINE' && item.routineId) {
			const routineId = item.routineId;
			postponeTarget = null;
			await runWithOptionalOptimism(
				item,
				() => postJson(`/api/routines/${routineId}/postpone`, { untilDate: targetDate }),
				() =>
					toastWithUndo(
						targetDate === opts.getTomorrowDateStr()
							? opts.messages.routinePostponedTomorrow(item.title)
							: opts.messages.routinePostponedDate(item.title, targetDate),
						() => postJson(`/api/routines/${routineId}/clear-schedule`),
						{ undoSuccessMessage: opts.messages.routineRestored(item.title) }
					),
				m.routines_postpone_error()
			);
			return;
		}

		if (item.kind === 'TODO' && item.todoId) {
			const todoId = item.todoId;
			const prevDate = item.plannedDate;
			postponeTarget = null;
			await runWithOptionalOptimism(
				item,
				() => postJson(`/api/todos/${todoId}/reschedule`, { plannedDate: targetDate }),
				() =>
					toastWithUndo(
						isTomorrow
							? m.common_moved_tomorrow_toast({ title: item.title })
							: m.common_moved_date_toast({ title: item.title, date: targetDate }),
						() => postJson(`/api/todos/${todoId}/reschedule`, { plannedDate: prevDate }),
						{ undoSuccessMessage: opts.messages.itemRestored(item.title) }
					),
				m.todos_reschedule_error()
			);
			return;
		}

		if (item.kind === 'PLAN' && item.planItemId) {
			const planItemId = item.planItemId;
			const prevDate = item.plannedDate ?? opts.getDefaultDateStr();
			postponeTarget = null;
			await runWithOptionalOptimism(
				item,
				() => postJson(`/api/plan-items/${planItemId}/reschedule`, { date: targetDate }),
				() =>
					toastWithUndo(
						isTomorrow
							? m.common_moved_tomorrow_toast({ title: item.title })
							: m.common_moved_date_toast({ title: item.title, date: targetDate }),
						() => postJson(`/api/plan-items/${planItemId}/reschedule`, { date: prevDate }),
						{ undoSuccessMessage: opts.messages.itemRestored(item.title) }
					),
				m.common_reschedule_item_error()
			);
		}
	}

	async function deletePlanItem(item: T) {
		if (!item.planItemId) return;
		const planItemId = item.planItemId;
		await runWithOptionalOptimism(
			item,
			() => deleteJson(`/api/plan-items/${planItemId}`),
			() => toast(m.common_removed_toast({ title: item.title })),
			m.common_action_failed()
		);
	}

	useShortcuts(
		{
			'list.clear': () => {
				swapSource = null;
			}
		},
		{ when: () => swapSource !== null }
	);

	return {
		get swapSource() {
			return swapSource;
		},
		get reflowDialogOpen() {
			return reflowDialogOpen;
		},
		set reflowDialogOpen(val: boolean) {
			reflowDialogOpen = val;
		},
		get changeTimeTarget() {
			return changeTimeTarget;
		},
		get changeTimeValue() {
			return changeTimeValue;
		},
		set changeTimeValue(val: string) {
			changeTimeValue = val;
		},
		get postponeTarget() {
			return postponeTarget;
		},
		get postponeDateValue() {
			return postponeDateValue;
		},
		set postponeDateValue(val: string) {
			postponeDateValue = val;
		},
		get allSchedulables() {
			return allSchedulables;
		},
		get scheduledSchedulables() {
			return scheduledSchedulables;
		},
		getDetailHref,
		toSchedulable,
		moveScheduled,
		startSwap,
		cancelSwap,
		completeSwap,
		toggleSwap,
		handleOpenOrSwap,
		toggleAllowOverlap,
		openChangeTime,
		closeChangeTime,
		updateTime,
		submitChangeTime,
		submitCascade,
		submitReflow,
		openPostponeDate,
		closePostponeDate,
		rescheduleToDate,
		deletePlanItem
	};
}
