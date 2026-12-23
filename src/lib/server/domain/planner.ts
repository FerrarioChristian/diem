import type { FocusLevel } from '#lib/domain/focus.js';
import { computeClockSpanMinutes } from './budget.js';
import { getDayCycleOffsetMinutes } from './day-cycle.js';

export type PlannerItemCategory = 'WORK' | 'ROUTINE' | 'EVENT';
export type PlannerCapacityStatus = 'LIGHT' | 'BALANCED' | 'HEAVY' | 'OVERBOOKED';

export interface PlannedBudgetItem {
	category: PlannerItemCategory;
	minutes: number;
	focusLevel: FocusLevel;
}

export interface PlannedDayBudgetInput {
	wakeTime: string;
	bedTime: string;
	items: PlannedBudgetItem[];
}

export interface PlannedDayBudgetResult {
	wakingCapacityMinutes: number;
	totalPlannedMinutes: number;
	workMinutes: number;
	workCount: number;
	routineMinutes: number;
	routineCount: number;
	eventMinutes: number;
	eventCount: number;
	freeBufferMinutes: number;
	overbookedMinutes: number;
	utilizationPercent: number;
	freePercent: number;
	byFocus: Record<FocusLevel, number>;
	status: PlannerCapacityStatus;
}

export interface TimeBlockOverlapInput {
	id: string;
	title: string;
	time: string; // 'HH:MM'
	estimatedMinutes: number | null;
	allowOverlap?: boolean;
}

/**
 * Computes the next-day planning budget split across Work & Projects, Routines,
 * Events, Free Buffer, and Focus Level mix.
 */
export function computePlannedDayBudget(input: PlannedDayBudgetInput): PlannedDayBudgetResult {
	const wakingCapacityMinutes = Math.max(
		60,
		computeClockSpanMinutes(input.wakeTime, input.bedTime)
	);

	let workMinutes = 0;
	let workCount = 0;
	let routineMinutes = 0;
	let routineCount = 0;
	let eventMinutes = 0;
	let eventCount = 0;

	const byFocus: Record<FocusLevel, number> = {
		HIGH: 0,
		MEDIUM: 0,
		LOW: 0
	};

	for (const item of input.items) {
		const mins = Math.max(0, Math.round(item.minutes));
		byFocus[item.focusLevel] += mins;
		if (item.category === 'WORK') {
			workMinutes += mins;
			workCount += 1;
		} else if (item.category === 'ROUTINE') {
			routineMinutes += mins;
			routineCount += 1;
		} else {
			eventMinutes += mins;
			eventCount += 1;
		}
	}

	const totalPlannedMinutes = workMinutes + routineMinutes + eventMinutes;
	const freeBufferMinutes = Math.max(0, wakingCapacityMinutes - totalPlannedMinutes);
	const overbookedMinutes = Math.max(0, totalPlannedMinutes - wakingCapacityMinutes);
	const rawPct = Math.round((totalPlannedMinutes / wakingCapacityMinutes) * 100);
	const utilizationPercent = Math.min(100, rawPct);
	const freePercent = Math.max(0, 100 - utilizationPercent);

	let status: PlannerCapacityStatus;
	if (overbookedMinutes > 0) {
		status = 'OVERBOOKED';
	} else if (rawPct >= 80) {
		status = 'HEAVY';
	} else if (rawPct >= 45) {
		status = 'BALANCED';
	} else {
		status = 'LIGHT';
	}

	return {
		wakingCapacityMinutes,
		totalPlannedMinutes,
		workMinutes,
		workCount,
		routineMinutes,
		routineCount,
		eventMinutes,
		eventCount,
		freeBufferMinutes,
		overbookedMinutes,
		utilizationPercent,
		freePercent,
		byFocus,
		status
	};
}

/**
 * Detects overlapping time-blocked items within the user's waking day cycle
 * (handling spans that cross midnight cleanly via `rolloverMinutes`).
 * Returns a Map from `item.id` to the titles of colliding items.
 */
export function detectTimeBlockOverlaps(
	items: TimeBlockOverlapInput[],
	rolloverMinutes: number
): Map<string, string[]> {
	const blocks = items.map((item) => {
		const start = getDayCycleOffsetMinutes(item.time, rolloverMinutes);
		const duration =
			item.estimatedMinutes !== null && item.estimatedMinutes > 0 ? item.estimatedMinutes : 30;
		return {
			id: item.id,
			title: item.title,
			start,
			end: start + duration,
			allowOverlap: Boolean(item.allowOverlap)
		};
	});

	const overlaps = new Map<string, string[]>();

	for (let i = 0; i < blocks.length; i++) {
		const a = blocks[i];
		for (let j = i + 1; j < blocks.length; j++) {
			const b = blocks[j];
			if (a.allowOverlap || b.allowOverlap) continue;
			if (a.start < b.end && b.start < a.end) {
				const aList = overlaps.get(a.id) ?? [];
				aList.push(b.title);
				overlaps.set(a.id, aList);

				const bList = overlaps.get(b.id) ?? [];
				bList.push(a.title);
				overlaps.set(b.id, bList);
			}
		}
	}

	return overlaps;
}
