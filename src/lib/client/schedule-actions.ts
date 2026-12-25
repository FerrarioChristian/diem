import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import {
	computeAdjacentSwapSchedule,
	computeDirectSwapSchedule,
	type SchedulableItem,
	type ScheduleItemKind,
	type ScheduleTimeChange
} from '#lib/domain/schedule-reorder.js';
import { postJson, toastWithUndo } from '#lib/client/toast.js';
import * as m from '#lib/paraglide/messages.js';

export async function toggleItemAllowOverlap(
	kind: ScheduleItemKind,
	id: string,
	allowOverlap: boolean
): Promise<boolean> {
	const ok = await postJson('/api/planner/allow-overlap', { kind, id, allowOverlap });
	if (!ok) {
		toast.error(m.schedule_update_failed());
		return false;
	}
	await invalidateAll();
	return true;
}

export async function applyScheduleChanges(
	changes: readonly ScheduleTimeChange[],
	successMessage: string
): Promise<boolean> {
	if (changes.length === 0) return true;

	const forwardPayload = {
		updates: changes.map((c) => ({
			kind: c.kind,
			id: c.entityId,
			time: c.newTime
		}))
	};

	const undoPayload = {
		updates: changes.map((c) => ({
			kind: c.kind,
			id: c.entityId,
			time: c.previousTime
		}))
	};

	const ok = await postJson('/api/planner/batch-reschedule', forwardPayload);
	if (!ok) {
		toast.error(m.schedule_update_failed());
		return false;
	}

	await invalidateAll();
	toastWithUndo(successMessage, () => postJson('/api/planner/batch-reschedule', undoPayload), {
		undoSuccessMessage: m.schedule_undo_toast()
	});
	return true;
}

export async function moveScheduledItem(
	items: readonly SchedulableItem[],
	rowId: string,
	title: string,
	direction: -1 | 1,
	rolloverMinutes: number
): Promise<boolean> {
	const changes = computeAdjacentSwapSchedule(items, rowId, direction, rolloverMinutes);
	if (changes.length === 0) return false;
	const other = changes.find((c) => c.rowId !== rowId);
	return applyScheduleChanges(
		changes,
		other
			? m.schedule_swapped_toast({ a: title, b: other.title })
			: m.schedule_cascaded_toast({ count: String(changes.length) })
	);
}

export async function swapScheduledItems(
	a: SchedulableItem,
	b: SchedulableItem,
	rolloverMinutes: number
): Promise<boolean> {
	const changes = computeDirectSwapSchedule(a, b, rolloverMinutes);
	if (changes.length === 0) return false;
	return applyScheduleChanges(changes, m.schedule_swapped_toast({ a: a.title, b: b.title }));
}

function postItemTime(
	kind: ScheduleItemKind,
	entityId: string,
	time: string | null
): Promise<boolean> {
	if (kind === 'ROUTINE') {
		return postJson(`/api/routines/${entityId}/reschedule-time`, { preferredTime: time });
	}
	if (kind === 'TODO') {
		return postJson(`/api/todos/${entityId}/reschedule`, { preferredTime: time });
	}
	return postJson(`/api/plan-items/${entityId}/reschedule`, { startTime: time });
}

export async function rescheduleItemTime(params: {
	kind: ScheduleItemKind;
	entityId: string;
	prevTime: string | null;
	nextTime: string | null;
	setMessage: string;
	clearedMessage: string;
	restoredMessage: string;
	errorMessage?: string;
}): Promise<boolean> {
	const ok = await postItemTime(params.kind, params.entityId, params.nextTime);
	if (!ok) {
		toast.error(params.errorMessage ?? m.common_update_time_error());
		return false;
	}
	await invalidateAll();
	toastWithUndo(
		params.nextTime ? params.setMessage : params.clearedMessage,
		() => postItemTime(params.kind, params.entityId, params.prevTime),
		{ undoSuccessMessage: params.restoredMessage }
	);
	return true;
}

export async function toggleActivityFavorite(
	activityId: string,
	activityName: string
): Promise<boolean> {
	const res = await fetch(`/api/activities/${activityId}/favorite`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: '{}'
	});
	if (!res.ok) {
		toast.error(m.activities_favorite_error());
		return false;
	}
	const data = await res.json().catch(() => ({}));
	toast(
		data.isFavorite
			? m.activities_pinned_toast({ name: activityName })
			: m.activities_unpinned_toast({ name: activityName })
	);
	await invalidateAll();
	return true;
}
