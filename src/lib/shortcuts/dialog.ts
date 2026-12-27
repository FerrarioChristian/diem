import { matchesKeyboardEvent, type RegisterableHotkeyChord } from '@tanstack/hotkeys';
import { isMacPlatform } from './format.js';
import { getAllShortcutHotkeys, SHORTCUT_DEFS, type ShortcutId } from './registry.js';

/**
 * Shared keyboard utilities for dialogs, sheets, forms, and roving radiogroups so modal flows
 * stay 100% keyboard-operable (`Enter`, `Mod+Enter`, `Tab`, `h`/`l` + arrow navigation) without
 * scattering imperative `if (event.key === ...)` chains across components.
 */

const MODIFIER_PREFIX_RE = /(?:^|\+)(?:Mod|Control|Ctrl|Alt|Option|Meta|Command|Cmd)\+/i;
const INTERACTIVE_PROTECTED_KEYS = new Set<string>(['Enter', 'Space']);

export function submitFormOnModEnter(event: KeyboardEvent, form?: HTMLFormElement): boolean {
	if (event.isComposing) return false;
	if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
		event.preventDefault();
		event.stopPropagation();
		form?.requestSubmit();
		return true;
	}
	return false;
}

export function isEditableTarget(target: EventTarget | null): boolean {
	if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
	if (target.isContentEditable) return true;
	return target.getAttribute('contenteditable') === 'true';
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
	if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
	return (
		target.closest(
			'button, a[href], input, textarea, select, [role="checkbox"], [role="combobox"], [role="switch"], [role="tab"], [role="radio"], [role="menuitem"]'
		) !== null
	);
}

/**
 * Returns all single-step chords registered for a `ShortcutId` in `SHORTCUT_DEFS` so
 * modal/sheet keymaps stay synchronized with the central shortcut registry.
 */
export function shortcutChords(id: ShortcutId): RegisterableHotkeyChord[] {
	return getAllShortcutHotkeys(SHORTCUT_DEFS[id]).filter(
		(spec): spec is string => typeof spec === 'string'
	) as RegisterableHotkeyChord[];
}

/**
 * Roving radiogroup arrow/Vim key helper (`ArrowLeft`/`ArrowUp`/`h` -> prev,
 * `ArrowRight`/`ArrowDown`/`l` -> next, `Home` -> first, `End` -> last).
 * Optionally focuses the newly selected radio button.
 */
export function handleRovingRadioKeydown<T extends string>(
	event: KeyboardEvent,
	options: readonly T[],
	current: T,
	onSelect: (next: T) => void,
	getButton?: (value: T) => HTMLElement | null | undefined
): boolean {
	if (options.length === 0) return false;
	if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;
	const idx = options.indexOf(current);
	let nextIdx: number;

	const lower = event.key.toLowerCase();
	if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || lower === 'l') {
		nextIdx = idx < 0 ? 0 : (idx + 1) % options.length;
	} else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || lower === 'h') {
		nextIdx = idx < 0 ? options.length - 1 : (idx - 1 + options.length) % options.length;
	} else if (event.key === 'Home') {
		nextIdx = 0;
	} else if (event.key === 'End') {
		nextIdx = options.length - 1;
	} else {
		return false;
	}

	event.preventDefault();
	event.stopPropagation();
	const nextVal = options[nextIdx];
	onSelect(nextVal);
	const targetBtn = getButton?.(nextVal);
	if (targetBtn) {
		queueMicrotask(() => targetBtn.focus());
	}
	return true;
}

/**
 * Checks whether focus currently lives inside a secondary popover/select/command menu overlay.
 */
export function hasNestedPopoverOpen(): boolean {
	if (typeof document === 'undefined') return false;
	return (
		document.querySelector(
			'[data-state="open"][data-slot="popover-content"], [data-state="open"][data-slot="select-content"], [data-state="open"][role="menu"], [data-state="open"][role="listbox"]'
		) !== null
	);
}

/**
 * Checks whether a child modal dialog/alertdialog is open on top of a sheet.
 */
export function hasNestedDialogOpen(): boolean {
	if (typeof document === 'undefined') return false;
	return (
		document.querySelector(
			'[data-state="open"][role="dialog"]:not([data-slot="sheet-content"]), [data-state="open"][role="alertdialog"]'
		) !== null
	);
}

export interface ModalKeyBinding {
	/** Single chord or array of equivalent chords (e.g. `'Mod+Enter'`, `['ArrowDown', 'J']`, `shortcutChords('list.next')`). */
	keys: RegisterableHotkeyChord | readonly RegisterableHotkeyChord[];
	run: (event: KeyboardEvent) => unknown;
	when?: (event: KeyboardEvent) => boolean;
	/** Allow triggering inside inputs/textareas/selects (defaults to `true` for modifier chords, `false` otherwise). */
	allowInEditable?: boolean;
	/** Allow triggering on interactive buttons/links/checkboxes/tabs (defaults to `false` for bare `Enter`/`Space`, `true` otherwise). */
	allowOnInteractive?: boolean;
	/** Allow OS key-repeat (defaults to `false`). */
	allowRepeat?: boolean;
}

export interface ModalKeymapOptions {
	/** Top-level guard for the modal/sheet. */
	when?: () => boolean;
	/** Suppress shortcuts while a nested popover/select/menu is open (defaults to `true`). */
	ignoreNestedPopovers?: boolean;
	/** Suppress shortcuts while a nested child dialog/alertdialog is open over a sheet (defaults to `false`). */
	ignoreNestedDialogs?: boolean;
}

/**
 * Creates a declarative `onkeydown` handler for dialogs and sheets backed by `@tanstack/hotkeys`'s
 * `matchesKeyboardEvent`, enforcing IME, editable-target, interactive-target, key-repeat, and
 * nested-overlay guards in one centralized place.
 */
export function createModalKeymap(
	bindings: readonly ModalKeyBinding[],
	options?: ModalKeymapOptions
): (event: KeyboardEvent) => void {
	return (event: KeyboardEvent) => {
		if (event.defaultPrevented || event.isComposing) return;
		if (options?.when && !options.when()) return;
		if (options?.ignoreNestedPopovers !== false && hasNestedPopoverOpen()) return;
		if (options?.ignoreNestedDialogs && hasNestedDialogOpen()) return;

		const platform = isMacPlatform() ? 'mac' : 'windows';
		const editable = isEditableTarget(event.target);
		const interactive = isInteractiveTarget(event.target);

		for (const binding of bindings) {
			if (event.repeat && !binding.allowRepeat) continue;
			const chords = Array.isArray(binding.keys) ? binding.keys : [binding.keys];
			for (const chord of chords) {
				if (!matchesKeyboardEvent(event, chord, platform)) continue;

				const chordStr = typeof chord === 'string' ? chord : '';
				const allowInEditable = binding.allowInEditable ?? MODIFIER_PREFIX_RE.test(chordStr);
				if (editable && !allowInEditable) continue;

				const allowOnInteractive =
					binding.allowOnInteractive ?? !INTERACTIVE_PROTECTED_KEYS.has(chordStr);
				if (interactive && !allowOnInteractive) continue;

				if (binding.when && !binding.when(event)) continue;

				event.preventDefault();
				event.stopPropagation();
				void binding.run(event);
				return;
			}
		}
	};
}

/**
 * Focuses an input/textarea shortly after a dialog opens so the hotkey character
 * that opened the dialog has finished its keyup/text-input cycle and cannot leak in.
 */
export function focusInputAfterOpen(
	getEl: () => HTMLInputElement | HTMLTextAreaElement | null | undefined,
	selectText = false
): void {
	setTimeout(() => {
		const el = getEl();
		if (!el || !el.isConnected) return;
		el.focus();
		if (selectText && el instanceof HTMLInputElement) {
			el.select();
		}
	}, 45);
}
