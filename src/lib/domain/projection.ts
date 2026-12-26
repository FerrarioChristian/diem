import { addDays, getIsoWeekday, getMonthYear } from '#lib/utils/date.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import {
	evaluateRoutine,
	normalizeTargetDayOfMonth,
	normalizeTargetWeekdays,
	resolveMonthlyOccurrenceDate,
	type RoutineRecurrenceType
} from './recurrence.js';

export type CalendarRoutineEventStatus = 'COMPLETED' | 'DUE_TODAY' | 'OVERDUE' | 'PROJECTED_FUTURE';

export interface ProjectableRoutine {
	id: string;
	name: string;
	sessionGroup: string;
	estimatedMinutes: number;
	preferredTime?: string | null;
	categoryId?: string | null;
	categoryName?: string | null;
	categoryIcon?: string;
	focusLevel?: FocusLevel;
	recurrenceType: RoutineRecurrenceType;
	frequencyDays: number | null;
	targetDaysOfWeek: number[] | null;
	targetDayOfMonth?: number | null;
	lastCompletedDate: string | null;
	postponedUntil?: string | null;
	skippedUntil?: string | null;
	pulledToDate?: string | null;
}

export interface RoutineCompletionRecord {
	routineId: string;
	completedDate: string;
	actualDurationSeconds: number | null;
	onTime: boolean;
}

export interface ProjectedRoutineEvent {
	routineId: string;
	name: string;
	sessionGroup: string;
	estimatedMinutes: number;
	preferredTime: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryIcon: string;
	focusLevel: FocusLevel;
	status: CalendarRoutineEventStatus;
	actualDurationSeconds: number | null;
	onTime: boolean;
	isPulledEarly?: boolean;
}

function toProjectedEvent(
	routine: ProjectableRoutine,
	overrides: {
		status: CalendarRoutineEventStatus;
		actualDurationSeconds: number | null;
		onTime: boolean;
		isPulledEarly?: boolean;
	}
): ProjectedRoutineEvent {
	return {
		routineId: routine.id,
		name: routine.name,
		sessionGroup: routine.sessionGroup,
		estimatedMinutes: routine.estimatedMinutes,
		preferredTime: routine.preferredTime ?? null,
		categoryId: routine.categoryId ?? null,
		categoryName: routine.categoryName ?? null,
		categoryIcon: routine.categoryIcon ?? 'folder',
		focusLevel: routine.focusLevel ?? 'LOW',
		...overrides
	};
}

/**
 * Projects routine events (past/present completions, today's pending/overdue, and future occurrences)
 * over any inclusive date range `[rangeStart, rangeEnd]`, respecting postpone/skip/pull overrides.
 */
export function projectRoutinesForRange(params: {
	routines: ProjectableRoutine[];
	completions: RoutineCompletionRecord[];
	rangeStart: string;
	rangeEnd: string;
	todayStr: string;
}): Record<string, ProjectedRoutineEvent[]> {
	const { routines, completions, rangeStart, rangeEnd, todayStr } = params;
	const routineById = new Map(routines.map((r) => [r.id, r]));
	const eventsByDate: Record<string, ProjectedRoutineEvent[]> = {};

	const pushEvent = (dateStr: string, ev: ProjectedRoutineEvent) => {
		if (dateStr < rangeStart || dateStr > rangeEnd) return;
		if (!eventsByDate[dateStr]) eventsByDate[dateStr] = [];
		eventsByDate[dateStr].push(ev);
	};

	const completedTodayIds = new Set<string>();

	// 1. Actual completions inside range
	for (const comp of completions) {
		if (comp.completedDate < rangeStart || comp.completedDate > rangeEnd) continue;
		const routine = routineById.get(comp.routineId);
		if (!routine) continue;

		if (comp.completedDate === todayStr) {
			completedTodayIds.add(routine.id);
		}

		pushEvent(
			comp.completedDate,
			toProjectedEvent(routine, {
				status: 'COMPLETED',
				actualDurationSeconds: comp.actualDurationSeconds,
				onTime: comp.onTime
			})
		);
	}

	// 2. Today's due / overdue / pulled routines (not already completed today)
	if (todayStr >= rangeStart && todayStr <= rangeEnd) {
		for (const routine of routines) {
			if (completedTodayIds.has(routine.id)) continue;
			const evaluation = evaluateRoutine(routine, todayStr);
			if (evaluation.status === 'DUE_TODAY' || evaluation.status === 'OVERDUE') {
				pushEvent(
					todayStr,
					toProjectedEvent(routine, {
						status: evaluation.status,
						actualDurationSeconds: null,
						onTime: evaluation.status === 'DUE_TODAY'
					})
				);
			}
		}
	}

	// 3. Future projections on [max(today + 1, rangeStart), rangeEnd]
	const tomorrowStr = addDays(todayStr, 1);
	const projectionStart = tomorrowStr > rangeStart ? tomorrowStr : rangeStart;

	if (projectionStart <= rangeEnd) {
		for (const routine of routines) {
			const evaluation = evaluateRoutine(routine, todayStr);
			const futurePullDate =
				routine.pulledToDate && routine.pulledToDate > todayStr ? routine.pulledToDate : null;
			const pullEventInRange =
				futurePullDate && futurePullDate >= projectionStart && futurePullDate <= rangeEnd
					? futurePullDate
					: null;

			if (routine.recurrenceType === 'DAYS_INTERVAL') {
				const interval =
					routine.frequencyDays !== null && routine.frequencyDays > 0 ? routine.frequencyDays : 7;

				let cursor: string;
				if (futurePullDate) {
					if (pullEventInRange) {
						pushEvent(
							pullEventInRange,
							toProjectedEvent(routine, {
								status: 'PROJECTED_FUTURE',
								actualDurationSeconds: null,
								onTime: true,
								isPulledEarly: true
							})
						);
					}
					cursor = addDays(futurePullDate, interval);
				} else {
					cursor = evaluation.nextDueDate;
					// If due today, overdue, or pulled today, assume completed today -> next is today + interval
					if (cursor <= todayStr) {
						cursor = addDays(todayStr, interval);
					}
				}

				while (cursor <= rangeEnd) {
					if (cursor >= projectionStart) {
						pushEvent(
							cursor,
							toProjectedEvent(routine, {
								status: 'PROJECTED_FUTURE',
								actualDurationSeconds: null,
								onTime: true
							})
						);
					}
					cursor = addDays(cursor, interval);
				}
			} else if (routine.recurrenceType === 'MONTHLY_DATE') {
				const targetDay = normalizeTargetDayOfMonth(routine.targetDayOfMonth);

				if (pullEventInRange) {
					pushEvent(
						pullEventInRange,
						toProjectedEvent(routine, {
							status: 'PROJECTED_FUTURE',
							actualDurationSeconds: null,
							onTime: true,
							isPulledEarly: true
						})
					);
				}

				const minFutureDate = futurePullDate
					? futurePullDate < evaluation.nextDueDate
						? addDays(evaluation.nextDueDate, 1)
						: addDays(futurePullDate, 1)
					: evaluation.status === 'POSTPONED' ||
						  (routine.skippedUntil && routine.skippedUntil > todayStr)
						? evaluation.nextDueDate
						: projectionStart;

				const effectiveStart = minFutureDate > projectionStart ? minFutureDate : projectionStart;

				// If postponed to a non-target day, still show that postponed date once
				if (
					!futurePullDate &&
					evaluation.status === 'POSTPONED' &&
					evaluation.nextDueDate >= projectionStart &&
					evaluation.nextDueDate <= rangeEnd
				) {
					const { year: py, month: pm } = getMonthYear(evaluation.nextDueDate);
					if (resolveMonthlyOccurrenceDate(py, pm, targetDay) !== evaluation.nextDueDate) {
						pushEvent(
							evaluation.nextDueDate,
							toProjectedEvent(routine, {
								status: 'PROJECTED_FUTURE',
								actualDurationSeconds: null,
								onTime: true
							})
						);
					}
				}

				let { year, month } = getMonthYear(effectiveStart);
				const endYm = getMonthYear(rangeEnd);
				while (year < endYm.year || (year === endYm.year && month <= endYm.month)) {
					const occ = resolveMonthlyOccurrenceDate(year, month, targetDay);
					if (occ >= effectiveStart && occ <= rangeEnd) {
						pushEvent(
							occ,
							toProjectedEvent(routine, {
								status: 'PROJECTED_FUTURE',
								actualDurationSeconds: null,
								onTime: true
							})
						);
					}
					if (month === 12) {
						year += 1;
						month = 1;
					} else {
						month += 1;
					}
				}
			} else {
				const weekdaySet = new Set(normalizeTargetWeekdays(routine.targetDaysOfWeek));

				if (pullEventInRange) {
					pushEvent(
						pullEventInRange,
						toProjectedEvent(routine, {
							status: 'PROJECTED_FUTURE',
							actualDurationSeconds: null,
							onTime: true,
							isPulledEarly: true
						})
					);
				}

				const minFutureDate = futurePullDate
					? futurePullDate < evaluation.nextDueDate
						? addDays(evaluation.nextDueDate, 1)
						: addDays(futurePullDate, 1)
					: evaluation.status === 'POSTPONED' ||
						  (routine.skippedUntil && routine.skippedUntil > todayStr)
						? evaluation.nextDueDate
						: projectionStart;

				// If postponed to a non-target weekday, still show that postponed date once
				if (
					!futurePullDate &&
					evaluation.status === 'POSTPONED' &&
					evaluation.nextDueDate >= projectionStart &&
					evaluation.nextDueDate <= rangeEnd &&
					!weekdaySet.has(getIsoWeekday(evaluation.nextDueDate))
				) {
					pushEvent(
						evaluation.nextDueDate,
						toProjectedEvent(routine, {
							status: 'PROJECTED_FUTURE',
							actualDurationSeconds: null,
							onTime: true
						})
					);
				}

				let cursor = minFutureDate > projectionStart ? minFutureDate : projectionStart;
				while (cursor <= rangeEnd) {
					if (weekdaySet.has(getIsoWeekday(cursor))) {
						pushEvent(
							cursor,
							toProjectedEvent(routine, {
								status: 'PROJECTED_FUTURE',
								actualDurationSeconds: null,
								onTime: true
							})
						);
					}
					cursor = addDays(cursor, 1);
				}
			}
		}
	}

	return eventsByDate;
}
