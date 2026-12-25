import { describe, expect, it } from 'bun:test';
import { matchesKeyboardEvent } from '@tanstack/hotkeys';
import {
	formatHotkeyInline,
	formatHotkeyTokens,
	normalizeHotkeyKey
} from '#lib/shortcuts/format.js';
import { createModalKeymap, shortcutChords } from '#lib/shortcuts/dialog.js';
import {
	SHORTCUT_DEFS,
	getAllShortcutHotkeys,
	matchesShortcutSearch,
	resolveHighestPriorityShortcut,
	type ShortcutDef,
	type ShortcutId
} from '#lib/shortcuts/registry.js';

describe('Shortcut formatting', () => {
	it('formats Mod+K for macOS and Windows/Linux', () => {
		expect(formatHotkeyTokens('Mod+K', true)).toEqual([['⌘', 'K']]);
		expect(formatHotkeyTokens('Mod+K', false)).toEqual([['Ctrl', 'K']]);
		expect(formatHotkeyInline('Mod+K', true)).toBe('⌘K');
		expect(formatHotkeyInline('Mod+K', false)).toBe('Ctrl K');
	});

	it('formats sequential chords as separate steps', () => {
		expect(formatHotkeyTokens(['G', 'T'], true)).toEqual([['G'], ['T']]);
		expect(formatHotkeyTokens(['G', 'G'], false)).toEqual([['G'], ['G']]);
		expect(formatHotkeyInline(['G', 'T'], true)).toBe('G T');
	});

	it('formats Shift combos and special keys consistently', () => {
		expect(formatHotkeyTokens('Shift+J', true)).toEqual([['⇧', 'J']]);
		expect(formatHotkeyInline('Shift+P', true)).toBe('⇧P');
		expect(formatHotkeyInline('Shift+P', false)).toBe('⇧P');
		expect(formatHotkeyTokens('Space', true)).toEqual([['Space']]);
		expect(formatHotkeyTokens('Enter', true)).toEqual([['↵']]);
		expect(formatHotkeyTokens('Escape', true)).toEqual([['Esc']]);
		expect(formatHotkeyTokens('Backspace', true)).toEqual([['⌫']]);
		expect(formatHotkeyTokens('ArrowDown', true)).toEqual([['↓']]);
		expect(formatHotkeyTokens('ArrowUp', true)).toEqual([['↑']]);
		expect(formatHotkeyTokens('Control+O', true)).toEqual([['⌃', 'O']]);
		expect(formatHotkeyTokens('Control+O', false)).toEqual([['Ctrl', 'O']]);
		expect(formatHotkeyInline('Control+O', true)).toBe('⌃O');
		expect(formatHotkeyInline('Control+O', false)).toBe('Ctrl O');
	});
});

describe('Shortcut registry invariants', () => {
	function assertUniqueHotkeys(defs: ShortcutDef[]) {
		const seen = new Map<string, ShortcutId>();
		for (const def of defs) {
			for (const spec of getAllShortcutHotkeys(def)) {
				const key = normalizeHotkeyKey(spec);
				const prev = seen.get(key);
				expect(prev).toBeUndefined();
				seen.set(key, def.id);
			}
		}
	}

	it('has no duplicate hotkeys within global scope', () => {
		const globals = Object.values(SHORTCUT_DEFS).filter((d) => d.scope === 'global');
		assertUniqueHotkeys(globals);
	});

	it('has no duplicate hotkeys within page scope', () => {
		const pageScoped = Object.values(SHORTCUT_DEFS).filter((d) => d.scope === 'page');
		assertUniqueHotkeys(pageScoped);
	});

	it('has no duplicate hotkeys within each page selection context', () => {
		const all = Object.values(SHORTCUT_DEFS);
		const listSelection = all.filter((d) => d.scope === 'selection' && d.group === 'List & Vim');

		const todaySelection = [
			...listSelection,
			...all.filter((d) => d.scope === 'selection' && d.group === 'Today')
		];
		assertUniqueHotkeys(todaySelection);

		const tomorrowSelection = [
			...listSelection,
			...all.filter((d) => d.scope === 'selection' && d.group === 'Tomorrow')
		];
		assertUniqueHotkeys(tomorrowSelection);

		const activitiesSelection = [
			...listSelection,
			...all.filter(
				(d) =>
					d.scope === 'selection' &&
					(d.id.startsWith('workspace.') || d.id.startsWith('activities.'))
			)
		];
		assertUniqueHotkeys(activitiesSelection);

		const routinesSelection = [
			...listSelection,
			...all.filter(
				(d) =>
					d.scope === 'selection' && (d.id.startsWith('workspace.') || d.id.startsWith('routines.'))
			)
		];
		assertUniqueHotkeys(routinesSelection);
	});

	it('preserves Vim gg without clashing with any G-navigation chord', () => {
		const navKeys = Object.values(SHORTCUT_DEFS)
			.filter((d) => d.id.startsWith('nav.'))
			.map((d) => normalizeHotkeyKey(d.hotkey));
		const listFirstKey = normalizeHotkeyKey(SHORTCUT_DEFS['list.first'].hotkey);

		expect(listFirstKey).toBe('G>G');
		expect(navKeys).not.toContain('G>G');
		expect(normalizeHotkeyKey(SHORTCUT_DEFS['nav.goals'].hotkey)).toBe('G>O');
		expect(normalizeHotkeyKey(SHORTCUT_DEFS['nav.categories'].hotkey)).toBe('G>L');
	});

	it('provides non-empty localized labels for every shortcut', () => {
		for (const def of Object.values(SHORTCUT_DEFS)) {
			expect(def.label().trim().length).toBeGreaterThan(0);
		}
	});
});

describe('Scope priority resolution', () => {
	it('resolves selection over page over global', () => {
		const candidates: ShortcutId[] = ['calendar.today', 'today.changeTime'];
		// Both active -> selection ('today.changeTime') beats page ('calendar.today')
		expect(resolveHighestPriorityShortcut(candidates, () => true)).toBe('today.changeTime');
		// Only page active -> returns page command
		expect(resolveHighestPriorityShortcut(candidates, (id) => id === 'calendar.today')).toBe(
			'calendar.today'
		);
		// None active -> null
		expect(resolveHighestPriorityShortcut(candidates, () => false)).toBeNull();
	});

	it('resolves selection-scoped timer over page-scoped create when sharing a trigger', () => {
		const candidates: ShortcutId[] = ['page.create', 'workspace.timer'];
		expect(resolveHighestPriorityShortcut(candidates, () => true)).toBe('workspace.timer');
		expect(resolveHighestPriorityShortcut(candidates, (id) => id === 'page.create')).toBe(
			'page.create'
		);
	});

	it('resolves page over global when sharing a hypothetical trigger', () => {
		const candidates: ShortcutId[] = ['nav.today', 'page.create'];
		expect(resolveHighestPriorityShortcut(candidates, () => true)).toBe('page.create');
		expect(resolveHighestPriorityShortcut(candidates, (id) => id === 'nav.today')).toBe(
			'nav.today'
		);
	});
});

describe('International keyboard layout safety (US & Italian macOS)', () => {
	function makeKeyEvent(init: {
		key: string;
		code: string;
		shiftKey?: boolean;
		metaKey?: boolean;
		ctrlKey?: boolean;
	}): KeyboardEvent {
		return {
			key: init.key,
			code: init.code,
			shiftKey: init.shiftKey ?? false,
			metaKey: init.metaKey ?? false,
			ctrlKey: init.ctrlKey ?? false,
			altKey: false,
			isComposing: false,
			getModifierState: () => false
		} as unknown as KeyboardEvent;
	}

	it('matches ? on both US (Shift+/) and Italian macOS (Shift+Minus)', () => {
		const usQuestion = makeKeyEvent({ key: '?', code: 'Slash', shiftKey: true });
		const itQuestion = makeKeyEvent({ key: '?', code: 'Minus', shiftKey: true });
		expect(matchesKeyboardEvent(usQuestion, '?', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(itQuestion, '?', 'mac')).toBe(true);
	});

	it('matches / on both US (Slash) and Italian macOS (Shift+Digit7)', () => {
		const usSlash = makeKeyEvent({ key: '/', code: 'Slash', shiftKey: false });
		const itSlash = makeKeyEvent({ key: '/', code: 'Digit7', shiftKey: true });
		expect(matchesKeyboardEvent(usSlash, '/', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(itSlash, '/', 'mac')).toBe(true);
	});

	it('distinguishes Shift+G from bare G and Shift+P from bare P', () => {
		const bareG = makeKeyEvent({ key: 'g', code: 'KeyG', shiftKey: false });
		const shiftG = makeKeyEvent({ key: 'G', code: 'KeyG', shiftKey: true });
		expect(matchesKeyboardEvent(bareG, 'G', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(bareG, 'Shift+G', 'mac')).toBe(false);
		expect(matchesKeyboardEvent(shiftG, 'Shift+G', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(shiftG, 'G', 'mac')).toBe(false);

		const bareP = makeKeyEvent({ key: 'p', code: 'KeyP', shiftKey: false });
		const shiftP = makeKeyEvent({ key: 'P', code: 'KeyP', shiftKey: true });
		expect(matchesKeyboardEvent(bareP, 'P', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(bareP, 'Shift+P', 'mac')).toBe(false);
		expect(matchesKeyboardEvent(shiftP, 'Shift+P', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(shiftP, 'P', 'mac')).toBe(false);
	});

	it('matches Control+O across macOS and Windows/Linux without triggering on bare O or Mod+O', () => {
		const ctrlO = makeKeyEvent({ key: 'o', code: 'KeyO', ctrlKey: true });
		const cmdO = makeKeyEvent({ key: 'o', code: 'KeyO', metaKey: true });
		const bareO = makeKeyEvent({ key: 'o', code: 'KeyO' });

		expect(matchesKeyboardEvent(ctrlO, 'Control+O', 'mac')).toBe(true);
		expect(matchesKeyboardEvent(ctrlO, 'Control+O', 'windows')).toBe(true);
		expect(matchesKeyboardEvent(cmdO, 'Control+O', 'mac')).toBe(false);
		expect(matchesKeyboardEvent(bareO, 'Control+O', 'mac')).toBe(false);
	});
});

describe('Declarative modal keymap (createModalKeymap)', () => {
	function makeModalEvent(init: {
		key: string;
		code: string;
		shiftKey?: boolean;
		metaKey?: boolean;
		ctrlKey?: boolean;
		repeat?: boolean;
	}): KeyboardEvent & { prevented: boolean; stopped: boolean } {
		const ev = {
			key: init.key,
			code: init.code,
			shiftKey: init.shiftKey ?? false,
			metaKey: init.metaKey ?? false,
			ctrlKey: init.ctrlKey ?? false,
			altKey: false,
			repeat: init.repeat ?? false,
			isComposing: false,
			target: null,
			prevented: false,
			stopped: false,
			getModifierState: () => false,
			preventDefault() {
				this.prevented = true;
			},
			stopPropagation() {
				this.stopped = true;
			}
		};
		return ev as unknown as KeyboardEvent & { prevented: boolean; stopped: boolean };
	}

	it('resolves registry chords via shortcutChords and ignores repeat unless opted in', () => {
		const calls: string[] = [];
		const handler = createModalKeymap([
			{ keys: shortcutChords('list.next'), run: () => void calls.push('next'), allowRepeat: true },
			{ keys: 'Space', run: () => void calls.push('space') }
		]);

		const jRepeat = makeModalEvent({ key: 'j', code: 'KeyJ', repeat: true });
		handler(jRepeat);
		expect(calls).toEqual(['next']);
		expect(jRepeat.prevented).toBe(true);

		const spaceRepeat = makeModalEvent({ key: ' ', code: 'Space', repeat: true });
		handler(spaceRepeat);
		expect(calls).toEqual(['next']);
		expect(spaceRepeat.prevented).toBe(false);

		const spaceOnce = makeModalEvent({ key: ' ', code: 'Space', repeat: false });
		handler(spaceOnce);
		expect(calls).toEqual(['next', 'space']);
		expect(spaceOnce.prevented).toBe(true);
	});

	it('respects per-binding when() guards and stops on first matching binding', () => {
		let phase: 'idle' | 'running' = 'idle';
		const calls: string[] = [];
		const handler = createModalKeymap([
			{
				keys: ['ArrowRight', 'L'],
				when: () => phase === 'idle',
				run: () => void calls.push('step')
			},
			{ keys: ['+', '='], when: () => phase === 'running', run: () => void calls.push('extend') }
		]);

		handler(makeModalEvent({ key: 'l', code: 'KeyL' }));
		handler(makeModalEvent({ key: '+', code: 'Equal', shiftKey: true }));
		expect(calls).toEqual(['step']);

		phase = 'running';
		handler(makeModalEvent({ key: 'l', code: 'KeyL' }));
		handler(makeModalEvent({ key: '+', code: 'Equal', shiftKey: true }));
		expect(calls).toEqual(['step', 'extend']);
	});
});

describe('Cheatsheet search (matchesShortcutSearch)', () => {
	it('matches shortcuts by label, group, chord, symbol, and modifier alias', () => {
		expect(matchesShortcutSearch(SHORTCUT_DEFS['general.undo'], 'undo')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['nav.back'], 'ctrl+o')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['nav.back'], '⌃o')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['nav.today'], 'g t')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['list.first'], 'gg')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['today.timer'], 'space')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['general.palette'], '⌘k')).toBe(true);
		expect(matchesShortcutSearch(SHORTCUT_DEFS['general.undo'], 'zzznomatch')).toBe(false);
	});
});
