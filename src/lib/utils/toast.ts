import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import * as m from '#lib/paraglide/messages.js';
import { undoToast } from '#lib/stores/undo-toast.svelte.js';

/**
 * Displays a shadcn Sonner toast with a 1-click Undo action button (and `U` shortcut support).
 */
export function toastWithUndo(
	message: string,
	onUndo: () => Promise<boolean | void>,
	opts?: { description?: string; undoSuccessMessage?: string }
) {
	let handled = false;
	let toastId: string | number = '';

	const executeUndo = async () => {
		if (handled) return;
		handled = true;
		undoToast.clear(toastId);
		toast.dismiss(toastId);
		try {
			const ok = await onUndo();
			if (ok !== false) {
				await invalidateAll();
				if (opts?.undoSuccessMessage) {
					toast(opts.undoSuccessMessage);
				}
			} else {
				toast.error(m.common_undo_error());
			}
		} catch {
			toast.error(m.common_undo_error());
		}
	};

	toastId = toast(message, {
		description: opts?.description,
		action: {
			label: m.common_undo_shortcut(),
			onClick: () => void executeUndo()
		},
		onDismiss: () => undoToast.clear(toastId),
		onAutoClose: () => undoToast.clear(toastId)
	});

	undoToast.register(toastId, executeUndo);
}

async function sendJson(
	method: 'POST' | 'PATCH',
	url: string,
	body: unknown = {}
): Promise<boolean> {
	const res = await fetch(url, {
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return res.ok;
}

export function postJson(url: string, body: unknown = {}): Promise<boolean> {
	return sendJson('POST', url, body);
}

export function patchJson(url: string, body: unknown = {}): Promise<boolean> {
	return sendJson('PATCH', url, body);
}

export async function postFormAction(
	action: string,
	fields: Record<string, string | number | null | undefined>
): Promise<boolean> {
	const body = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		if (value !== undefined && value !== null && value !== '') {
			body.set(key, String(value));
		}
	}
	const res = await fetch(action, {
		method: 'POST',
		body
	});
	if (!res.ok) return false;
	const result = deserialize(await res.text());
	return result.type === 'success';
}
