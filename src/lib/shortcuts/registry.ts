import * as m from '#lib/paraglide/messages.js';
import { formatHotkeyInline, formatHotkeyTokens, type HotkeySpec } from './format.js';

export type ShortcutScope = 'modal' | 'selection' | 'page' | 'global';

export const SCOPE_PRIORITY: readonly ShortcutScope[] = [
	'modal',
	'selection',
	'page',
	'global'
] as const;

export type ShortcutGroup =
	'General' | 'Navigation' | 'List & Vim' | 'Today' | 'Tomorrow' | 'Calendar' | 'Workspace';

export const SHORTCUT_GROUP_ORDER: readonly ShortcutGroup[] = [
	'General',
	'Navigation',
	'List & Vim',
	'Today',
	'Tomorrow',
	'Calendar',
	'Workspace'
] as const;

export type ShortcutId =
	// General
	| 'general.palette'
	| 'general.cheatsheet'
	| 'general.toggleSidebar'
	| 'general.undo'
	| 'page.focusSearch'
	// Navigation chords
	| 'nav.back'
	| 'nav.today'
	| 'nav.tomorrow'
	| 'nav.calendar'
	| 'nav.stats'
	| 'nav.activities'
	| 'nav.routines'
	| 'nav.goals'
	| 'nav.categories'
	// Universal Vim list navigation
	| 'list.next'
	| 'list.prev'
	| 'list.first'
	| 'list.last'
	| 'list.open'
	| 'list.clear'
	// Page-scoped actions
	| 'page.create'
	| 'calendar.prev'
	| 'calendar.next'
	| 'calendar.today'
	| 'calendar.viewWeek'
	| 'calendar.viewMonth'
	// Today selection actions
	| 'today.complete'
	| 'today.timer'
	| 'today.changeTime'
	| 'today.postponeTomorrow'
	| 'today.postponeDate'
	| 'today.skipRoutine'
	| 'today.moveDown'
	| 'today.moveUp'
	| 'today.swap'
	// Tomorrow selection actions
	| 'tomorrow.snapAfterPrev'
	| 'tomorrow.changeTime'
	| 'tomorrow.editDuration'
	| 'tomorrow.pushNextDay'
	| 'tomorrow.moveDate'
	| 'tomorrow.moveDown'
	| 'tomorrow.moveUp'
	| 'tomorrow.swap'
	| 'tomorrow.removeOrUnplan'
	// Workspace selection actions
	| 'workspace.timer'
	| 'workspace.edit'
	| 'activities.favorite'
	| 'routines.complete'
	| 'routines.postpone';

export interface ShortcutDef {
	id: ShortcutId;
	hotkey: HotkeySpec;
	/** Alternate trigger hotkeys bound to the same command (e.g. ArrowDown for J, X for Space). */
	altHotkeys?: readonly HotkeySpec[];
	scope: ShortcutScope;
	group: ShortcutGroup;
	label: () => string;
	/** Surface in the Mod+K Command Palette when active. Defaults to false unless set. */
	palette?: boolean;
	/** Surface in the ? Keyboard Shortcuts cheatsheet. Defaults to true. */
	cheatsheet?: boolean;
	/** If true, key listener is managed externally (e.g. Sidebar's Mod+B); do not register a duplicate listener. */
	metadataOnly?: boolean;
	/** If true, allowed to trigger even while an input or overlay is active (only Mod+K). */
	allowEverywhere?: boolean;
}

export const SHORTCUT_DEFS: Record<ShortcutId, ShortcutDef> = {
	// A. General
	'general.palette': {
		id: 'general.palette',
		hotkey: 'Mod+K',
		scope: 'global',
		group: 'General',
		label: () => m.shortcut_general_palette(),
		palette: false,
		cheatsheet: true,
		allowEverywhere: true
	},
	'general.cheatsheet': {
		id: 'general.cheatsheet',
		hotkey: '?',
		scope: 'global',
		group: 'General',
		label: () => m.shortcut_general_cheatsheet(),
		palette: true,
		cheatsheet: true
	},
	'general.toggleSidebar': {
		id: 'general.toggleSidebar',
		hotkey: 'Mod+B',
		scope: 'global',
		group: 'General',
		label: () => m.shortcut_general_toggle_sidebar(),
		palette: true,
		cheatsheet: true,
		metadataOnly: true
	},
	'general.undo': {
		id: 'general.undo',
		hotkey: 'U',
		scope: 'global',
		group: 'General',
		label: () => m.shortcut_general_undo(),
		palette: false,
		cheatsheet: true
	},
	'page.focusSearch': {
		id: 'page.focusSearch',
		hotkey: '/',
		scope: 'page',
		group: 'General',
		label: () => m.shortcut_page_focus_search(),
		palette: true,
		cheatsheet: true
	},

	// B. Navigation
	'nav.back': {
		id: 'nav.back',
		hotkey: 'Control+O',
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_back(),
		palette: true,
		cheatsheet: true
	},
	'nav.today': {
		id: 'nav.today',
		hotkey: ['G', 'T'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_today(),
		palette: true,
		cheatsheet: true
	},
	'nav.tomorrow': {
		id: 'nav.tomorrow',
		hotkey: ['G', 'M'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_tomorrow(),
		palette: true,
		cheatsheet: true
	},
	'nav.calendar': {
		id: 'nav.calendar',
		hotkey: ['G', 'C'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_calendar(),
		palette: true,
		cheatsheet: true
	},
	'nav.stats': {
		id: 'nav.stats',
		hotkey: ['G', 'S'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_stats(),
		palette: true,
		cheatsheet: true
	},
	'nav.activities': {
		id: 'nav.activities',
		hotkey: ['G', 'A'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_activities(),
		palette: true,
		cheatsheet: true
	},
	'nav.routines': {
		id: 'nav.routines',
		hotkey: ['G', 'R'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_routines(),
		palette: true,
		cheatsheet: true
	},
	'nav.goals': {
		id: 'nav.goals',
		hotkey: ['G', 'O'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_goals(),
		palette: true,
		cheatsheet: true
	},
	'nav.categories': {
		id: 'nav.categories',
		hotkey: ['G', 'L'],
		scope: 'global',
		group: 'Navigation',
		label: () => m.shortcut_nav_categories(),
		palette: true,
		cheatsheet: true
	},

	// C. Universal Vim List Navigation
	'list.next': {
		id: 'list.next',
		hotkey: 'J',
		altHotkeys: ['ArrowDown'],
		scope: 'page',
		group: 'List & Vim',
		label: () => m.shortcut_list_next(),
		palette: false,
		cheatsheet: true
	},
	'list.prev': {
		id: 'list.prev',
		hotkey: 'K',
		altHotkeys: ['ArrowUp'],
		scope: 'page',
		group: 'List & Vim',
		label: () => m.shortcut_list_prev(),
		palette: false,
		cheatsheet: true
	},
	'list.first': {
		id: 'list.first',
		hotkey: ['G', 'G'],
		scope: 'page',
		group: 'List & Vim',
		label: () => m.shortcut_list_first(),
		palette: false,
		cheatsheet: true
	},
	'list.last': {
		id: 'list.last',
		hotkey: 'Shift+G',
		scope: 'page',
		group: 'List & Vim',
		label: () => m.shortcut_list_last(),
		palette: false,
		cheatsheet: true
	},
	'list.open': {
		id: 'list.open',
		hotkey: 'Enter',
		scope: 'selection',
		group: 'List & Vim',
		label: () => m.shortcut_list_open(),
		palette: true,
		cheatsheet: true
	},
	'list.clear': {
		id: 'list.clear',
		hotkey: 'Escape',
		scope: 'selection',
		group: 'List & Vim',
		label: () => m.shortcut_list_clear(),
		palette: false,
		cheatsheet: true
	},

	// D. Page-Scoped Actions & Calendar
	'page.create': {
		id: 'page.create',
		hotkey: 'C',
		scope: 'page',
		group: 'General',
		label: () => m.shortcut_page_create(),
		palette: true,
		cheatsheet: true
	},
	'calendar.prev': {
		id: 'calendar.prev',
		hotkey: 'H',
		scope: 'page',
		group: 'Calendar',
		label: () => m.shortcut_calendar_prev(),
		palette: true,
		cheatsheet: true
	},
	'calendar.next': {
		id: 'calendar.next',
		hotkey: 'L',
		scope: 'page',
		group: 'Calendar',
		label: () => m.shortcut_calendar_next(),
		palette: true,
		cheatsheet: true
	},
	'calendar.today': {
		id: 'calendar.today',
		hotkey: 'T',
		scope: 'page',
		group: 'Calendar',
		label: () => m.shortcut_calendar_today(),
		palette: true,
		cheatsheet: true
	},
	'calendar.viewWeek': {
		id: 'calendar.viewWeek',
		hotkey: 'W',
		scope: 'page',
		group: 'Calendar',
		label: () => m.shortcut_calendar_view_week(),
		palette: true,
		cheatsheet: true
	},
	'calendar.viewMonth': {
		id: 'calendar.viewMonth',
		hotkey: 'M',
		scope: 'page',
		group: 'Calendar',
		label: () => m.shortcut_calendar_view_month(),
		palette: true,
		cheatsheet: true
	},

	// E1. Today Selection Actions
	'today.complete': {
		id: 'today.complete',
		hotkey: 'X',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_complete(),
		palette: true,
		cheatsheet: true
	},
	'today.timer': {
		id: 'today.timer',
		hotkey: 'S',
		altHotkeys: ['Space'],
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_timer(),
		palette: true,
		cheatsheet: true
	},
	'today.changeTime': {
		id: 'today.changeTime',
		hotkey: 'T',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_change_time(),
		palette: true,
		cheatsheet: true
	},
	'today.postponeTomorrow': {
		id: 'today.postponeTomorrow',
		hotkey: 'P',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_postpone_tomorrow(),
		palette: true,
		cheatsheet: true
	},
	'today.postponeDate': {
		id: 'today.postponeDate',
		hotkey: 'Shift+P',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_postpone_date(),
		palette: true,
		cheatsheet: true
	},
	'today.skipRoutine': {
		id: 'today.skipRoutine',
		hotkey: 'Shift+S',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_skip_routine(),
		palette: true,
		cheatsheet: true
	},
	'today.moveDown': {
		id: 'today.moveDown',
		hotkey: 'Shift+J',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_move_down(),
		palette: true,
		cheatsheet: true
	},
	'today.moveUp': {
		id: 'today.moveUp',
		hotkey: 'Shift+K',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_today_move_up(),
		palette: true,
		cheatsheet: true
	},
	'today.swap': {
		id: 'today.swap',
		hotkey: 'W',
		scope: 'selection',
		group: 'Today',
		label: () => m.shortcut_schedule_swap(),
		palette: true,
		cheatsheet: true
	},

	// E2. Tomorrow Selection Actions
	'tomorrow.snapAfterPrev': {
		id: 'tomorrow.snapAfterPrev',
		hotkey: 'A',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_snap_after_prev(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.changeTime': {
		id: 'tomorrow.changeTime',
		hotkey: 'T',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_change_time(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.editDuration': {
		id: 'tomorrow.editDuration',
		hotkey: 'D',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_edit_duration(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.pushNextDay': {
		id: 'tomorrow.pushNextDay',
		hotkey: 'P',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_push_next_day(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.moveDate': {
		id: 'tomorrow.moveDate',
		hotkey: 'Shift+P',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_move_date(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.moveDown': {
		id: 'tomorrow.moveDown',
		hotkey: 'Shift+J',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_move_down(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.moveUp': {
		id: 'tomorrow.moveUp',
		hotkey: 'Shift+K',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_move_up(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.swap': {
		id: 'tomorrow.swap',
		hotkey: 'W',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_schedule_swap(),
		palette: true,
		cheatsheet: true
	},
	'tomorrow.removeOrUnplan': {
		id: 'tomorrow.removeOrUnplan',
		hotkey: 'Backspace',
		scope: 'selection',
		group: 'Tomorrow',
		label: () => m.shortcut_tomorrow_remove_or_unplan(),
		palette: true,
		cheatsheet: true
	},

	// E3. Workspace Selection Actions (Activities & Routines)
	'workspace.timer': {
		id: 'workspace.timer',
		hotkey: 'S',
		altHotkeys: ['Space'],
		scope: 'selection',
		group: 'Workspace',
		label: () => m.shortcut_workspace_timer(),
		palette: true,
		cheatsheet: true
	},
	'workspace.edit': {
		id: 'workspace.edit',
		hotkey: 'E',
		scope: 'selection',
		group: 'Workspace',
		label: () => m.shortcut_workspace_edit(),
		palette: true,
		cheatsheet: true
	},
	'activities.favorite': {
		id: 'activities.favorite',
		hotkey: 'F',
		scope: 'selection',
		group: 'Workspace',
		label: () => m.shortcut_activities_favorite(),
		palette: true,
		cheatsheet: true
	},
	'routines.complete': {
		id: 'routines.complete',
		hotkey: 'X',
		scope: 'selection',
		group: 'Workspace',
		label: () => m.shortcut_routines_complete(),
		palette: true,
		cheatsheet: true
	},
	'routines.postpone': {
		id: 'routines.postpone',
		hotkey: 'P',
		scope: 'selection',
		group: 'Workspace',
		label: () => m.shortcut_routines_postpone(),
		palette: true,
		cheatsheet: true
	}
};

export function getShortcutGroupLabel(group: ShortcutGroup): string {
	switch (group) {
		case 'General':
			return m.shortcuts_group_general();
		case 'Navigation':
			return m.shortcuts_group_navigation();
		case 'List & Vim':
			return m.shortcuts_group_list();
		case 'Today':
			return m.shortcuts_group_today();
		case 'Tomorrow':
			return m.shortcuts_group_tomorrow();
		case 'Calendar':
			return m.shortcuts_group_calendar();
		case 'Workspace':
			return m.shortcuts_group_workspace();
	}
}

export function getAllShortcutHotkeys(def: ShortcutDef): HotkeySpec[] {
	return def.altHotkeys ? [def.hotkey, ...def.altHotkeys] : [def.hotkey];
}

/**
 * Matches a shortcut definition against a free-text query by checking both its localized
 * label/group and its key representations (raw specs, macOS symbols, and Ctrl/Cmd aliases).
 */
export function matchesShortcutSearch(def: ShortcutDef, rawQuery: string): boolean {
	const query = rawQuery.trim().toLowerCase();
	if (!query) return true;

	const parts: string[] = [def.label(), getShortcutGroupLabel(def.group), def.group];
	for (const spec of getAllShortcutHotkeys(def)) {
		if (typeof spec === 'string') {
			parts.push(
				spec,
				spec.replace(/Control/gi, 'Ctrl'),
				spec.replace(/Mod/gi, 'Cmd'),
				spec.replace(/Mod/gi, 'Ctrl')
			);
		} else {
			parts.push(spec.join(' '), spec.join(''));
		}
		parts.push(
			formatHotkeyInline(spec, true),
			formatHotkeyInline(spec, false),
			formatHotkeyTokens(spec, true)
				.map((step) => step.join('+'))
				.join(' '),
			formatHotkeyTokens(spec, false)
				.map((step) => step.join('+'))
				.join(' ')
		);
	}

	const haystack = parts.join(' ').toLowerCase();
	if (haystack.includes(query)) return true;

	const tokens = query.split(/\s+/).filter(Boolean);
	return tokens.length > 1 && tokens.every((token) => haystack.includes(token));
}

export function getScopePriorityIndex(scope: ShortcutScope): number {
	return SCOPE_PRIORITY.indexOf(scope);
}

/**
 * Pure scope resolution: given candidate shortcut IDs sharing a trigger key and a predicate
 * indicating whether each ID has an active handler right now, returns the highest-priority
 * active ShortcutId (`modal` > `selection` > `page` > `global`).
 */
export function resolveHighestPriorityShortcut(
	candidateIds: readonly ShortcutId[],
	isActive: (id: ShortcutId) => boolean
): ShortcutId | null {
	let winner: ShortcutId | null = null;
	let winnerPriority = Number.POSITIVE_INFINITY;

	for (const id of candidateIds) {
		if (!isActive(id)) continue;
		const priority = getScopePriorityIndex(SHORTCUT_DEFS[id].scope);
		if (priority < winnerPriority) {
			winner = id;
			winnerPriority = priority;
		}
	}

	return winner;
}
