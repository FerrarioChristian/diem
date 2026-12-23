export type FocusLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type TimeSlot = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'FLEXIBLE';

export const FOCUS_LEVELS: readonly FocusLevel[] = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const TIME_SLOTS: readonly TimeSlot[] = [
	'MORNING',
	'AFTERNOON',
	'EVENING',
	'FLEXIBLE'
] as const;

export interface ActiveSessionFocusRef {
	id: string;
	activityId: string;
	activityName: string;
	focusLevel: FocusLevel;
}

export type FocusConflictCode = 'INCOMING_HIGH' | 'ACTIVE_HIGH' | 'MEDIUM_PAIR';

export interface PureFocusCompatibilityResult<
	T extends ActiveSessionFocusRef = ActiveSessionFocusRef
> {
	compatible: boolean;
	conflicting: T[];
	reasonCode: FocusConflictCode | null;
}

/**
 * Pure focus compatibility rules (zero UI / i18n dependencies):
 * - No active sessions -> compatible.
 * - Incoming HIGH conflicts with ANY active session.
 * - Any active HIGH conflicts with ANY incoming session.
 * - Incoming MEDIUM conflicts with active MEDIUM (compatible with LOW only).
 * - Incoming LOW is compatible with active LOW or MEDIUM.
 */
export function evaluateFocusCompatibility<T extends ActiveSessionFocusRef>(
	activeSessions: T[],
	incomingLevel: FocusLevel,
	incomingActivityId?: string
): PureFocusCompatibilityResult<T> {
	const others = incomingActivityId
		? activeSessions.filter((s) => s.activityId !== incomingActivityId)
		: activeSessions;

	if (others.length === 0) {
		return { compatible: true, conflicting: [], reasonCode: null };
	}

	if (incomingLevel === 'HIGH') {
		return {
			compatible: false,
			conflicting: others,
			reasonCode: 'INCOMING_HIGH'
		};
	}

	const highActive = others.filter((s) => s.focusLevel === 'HIGH');
	if (highActive.length > 0) {
		return {
			compatible: false,
			conflicting: highActive,
			reasonCode: 'ACTIVE_HIGH'
		};
	}

	if (incomingLevel === 'MEDIUM') {
		const mediumActive = others.filter((s) => s.focusLevel === 'MEDIUM');
		if (mediumActive.length > 0) {
			return {
				compatible: false,
				conflicting: mediumActive,
				reasonCode: 'MEDIUM_PAIR'
			};
		}
	}

	return { compatible: true, conflicting: [], reasonCode: null };
}
