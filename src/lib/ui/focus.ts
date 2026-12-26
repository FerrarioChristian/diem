import * as m from '#lib/paraglide/messages.js';
import {
	evaluateFocusCompatibility,
	FOCUS_LEVELS,
	TIME_SLOTS,
	type ActiveSessionFocusRef,
	type FocusConflictCode,
	type FocusLevel,
	type TimeSlot
} from '#lib/domain/focus.js';

export {
	evaluateFocusCompatibility,
	FOCUS_LEVELS,
	TIME_SLOTS,
	type ActiveSessionFocusRef,
	type FocusConflictCode,
	type FocusLevel,
	type TimeSlot
};

export interface FocusLevelMeta {
	level: FocusLevel;
	label: string;
	shortLabel: string;
	description: string;
	dotClass: string;
	barClass: string;
	badgeClass: string;
	hex: string;
}

export const FOCUS_LEVEL_META: Record<FocusLevel, FocusLevelMeta> = {
	LOW: {
		level: 'LOW',
		get label() {
			return m.focus_low();
		},
		get shortLabel() {
			return m.focus_low_short();
		},
		get description() {
			return m.focus_low_desc();
		},
		dotClass: 'bg-emerald-500',
		barClass: 'bg-emerald-500',
		badgeClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
		hex: '#10b981'
	},
	MEDIUM: {
		level: 'MEDIUM',
		get label() {
			return m.focus_medium();
		},
		get shortLabel() {
			return m.focus_medium_short();
		},
		get description() {
			return m.focus_medium_desc();
		},
		dotClass: 'bg-amber-500',
		barClass: 'bg-amber-500',
		badgeClass: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300',
		hex: '#f59e0b'
	},
	HIGH: {
		level: 'HIGH',
		get label() {
			return m.focus_high();
		},
		get shortLabel() {
			return m.focus_high_short();
		},
		get description() {
			return m.focus_high_desc();
		},
		dotClass: 'bg-rose-500',
		barClass: 'bg-rose-500',
		badgeClass: 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300',
		hex: '#f43f5e'
	}
};

export const TIME_SLOT_META: Record<
	TimeSlot,
	{ slot: TimeSlot; label: string; sortOrder: number }
> = {
	MORNING: {
		slot: 'MORNING',
		get label() {
			return m.time_slot_morning();
		},
		sortOrder: 0
	},
	AFTERNOON: {
		slot: 'AFTERNOON',
		get label() {
			return m.time_slot_afternoon();
		},
		sortOrder: 1
	},
	EVENING: {
		slot: 'EVENING',
		get label() {
			return m.time_slot_evening();
		},
		sortOrder: 2
	},
	FLEXIBLE: {
		slot: 'FLEXIBLE',
		get label() {
			return m.time_slot_flexible();
		},
		sortOrder: 3
	}
};

export function getFocusMeta(level: string | null | undefined): FocusLevelMeta {
	if (level === 'LOW' || level === 'MEDIUM' || level === 'HIGH') {
		return FOCUS_LEVEL_META[level];
	}
	return FOCUS_LEVEL_META.HIGH;
}

export function getTimeSlotMeta(slot: string | null | undefined) {
	if (slot === 'MORNING' || slot === 'AFTERNOON' || slot === 'EVENING' || slot === 'FLEXIBLE') {
		return TIME_SLOT_META[slot];
	}
	return TIME_SLOT_META.FLEXIBLE;
}

export interface FocusCompatibilityResult<T extends ActiveSessionFocusRef = ActiveSessionFocusRef> {
	compatible: boolean;
	conflicting: T[];
	reason: string | null;
}

function formatFocusConflictReason(code: FocusConflictCode | null): string | null {
	if (code === 'INCOMING_HIGH') return m.focus_conflict_incoming_high();
	if (code === 'ACTIVE_HIGH') return m.focus_conflict_active_high();
	if (code === 'MEDIUM_PAIR') return m.focus_conflict_medium_pair();
	return null;
}

/**
 * UI-localized wrapper around `evaluateFocusCompatibility`.
 */
export function checkFocusCompatibility<T extends ActiveSessionFocusRef>(
	activeSessions: T[],
	incomingLevel: FocusLevel,
	incomingActivityId?: string
): FocusCompatibilityResult<T> {
	const result = evaluateFocusCompatibility(activeSessions, incomingLevel, incomingActivityId);
	return {
		compatible: result.compatible,
		conflicting: result.conflicting,
		reason: formatFocusConflictReason(result.reasonCode)
	};
}
