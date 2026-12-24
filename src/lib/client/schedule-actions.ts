import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import type { ScheduleItemKind, ScheduleTimeChange } from '#lib/domain/schedule-reorder.js';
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
