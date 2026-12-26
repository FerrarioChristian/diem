import type { PlannerCapacityStatus } from '#lib/domain/planner.js';
export {
	computeDraggedTimeSlot,
	computeResizedDuration,
	minuteOffsetToHm,
	snapMinutes
} from '#lib/domain/calendar-grid.js';
import { parseHmToMinutes as parseHmOrNull } from '#lib/utils/date.js';
import { fuzzyMatchFields } from '#lib/utils/fuzzy.js';
import type {
	CalendarDayView,
	CalendarPlanEventView,
	CalendarWorkTargetView
} from '#lib/server/services/calendar.service.js';
import type { ProjectedRoutineEvent } from '#lib/domain/projection.js';
import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
import type { FocusLevel } from '#lib/domain/focus.js';
import * as m from '#lib/paraglide/messages.js';

export type CalendarTypeFilter = 'all' | 'WORK' | 'ROUTINE' | 'EVENT';

export interface CalendarFilters {
	searchQuery: string;
	selectedType: CalendarTypeFilter;
	selectedCategoryId: string;
	showRoutines: boolean;
}

export interface UnifiedCalendarItem {
	uid: string;
	kind: 'WORK_BLOCK' | 'TODO' | 'EVENT' | 'ROUTINE';
	filterGroup: 'WORK' | 'ROUTINE' | 'EVENT';
	date: string;
	title: string;
	time: string | null;
	durationMinutes: number | null;
	completed: boolean;
	isOverdue: boolean;
	focusLevel: FocusLevel;
	categoryId: string | null;
	categoryName: string | null;
	categoryIcon: string;
	activityId: string | null;
	activityName: string | null;
	canRescheduleDate: boolean;
	planItemId?: string;
	rawWorkBlock?: CalendarWorkTargetView;
	rawTodo?: ActivityTodoView;
	rawEvent?: CalendarPlanEventView;
	rawRoutine?: ProjectedRoutineEvent;
}

export interface PositionedTimeBlock {
	item: UnifiedCalendarItem;
	topPx: number;
	heightPx: number;
	col: number;
	totalCols: number;
}

export interface WeekHourSlot {
	index: number;
	label: string;
	minuteOffset: number;
}

export const CAPACITY_BADGE_META: Record<
	PlannerCapacityStatus,
	{ label: string; badgeClass: string; dotClass: string }
> = {
	LIGHT: {
		get label() {
			return m.calendar_capacity_light();
		},
		badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
		dotClass: 'bg-emerald-500'
	},
	BALANCED: {
		get label() {
			return m.calendar_capacity_balanced();
		},
		badgeClass: 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300',
		dotClass: 'bg-blue-500'
	},
	HEAVY: {
		get label() {
			return m.calendar_capacity_heavy();
		},
		badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
		dotClass: 'bg-amber-500'
	},
	OVERBOOKED: {
		get label() {
			return m.calendar_capacity_overbooked();
		},
		badgeClass: 'border-destructive/40 bg-destructive/10 text-destructive',
		dotClass: 'bg-destructive'
	}
};

export function parseHmToMinutes(hm: string | null | undefined, fallback: number): number {
	return parseHmOrNull(hm) ?? fallback;
}

export function buildWeekHourSlots(
	wakeTime: string,
	bedTime: string,
	scheduledItems: readonly { time?: string | null; durationMinutes?: number | null }[] = []
): { startMinute: number; totalMinutes: number; hours: WeekHourSlot[] } {
	const wakeMin = parseHmToMinutes(wakeTime, 8 * 60);
	const bedMin = parseHmToMinutes(bedTime, 23 * 60 + 30);
	let startMinute = Math.floor(wakeMin / 60) * 60;
	let adjustedBed = bedMin <= startMinute ? bedMin + 1440 : bedMin;

	for (const item of scheduledItems) {
		const rawStart = parseHmToMinutes(item.time, -1);
		if (rawStart < 0) continue;
		const dur = Math.max(15, item.durationMinutes ?? 30);
		const normalizedStart = rawStart < startMinute ? rawStart + 1440 : rawStart;

		if (normalizedStart >= startMinute && normalizedStart + dur <= adjustedBed) {
			continue;
		}

		// Decide whether an item falling inside the sleep gap belongs before wakeTime or after bedTime
		const beforeWakeDist = startMinute - rawStart;
		const afterBedDist = normalizedStart - adjustedBed;
		if (rawStart < startMinute && beforeWakeDist <= afterBedDist) {
			startMinute = Math.floor(rawStart / 60) * 60;
		} else if (normalizedStart + dur > adjustedBed) {
			adjustedBed = Math.min(startMinute + 1440, normalizedStart + dur);
		}
	}

	const spanHours = Math.max(8, Math.min(24, Math.ceil((adjustedBed - startMinute) / 60)));

	const hours: WeekHourSlot[] = [];
	for (let i = 0; i < spanHours; i++) {
		const m = (startMinute + i * 60) % 1440;
		const h = Math.floor(m / 60);
		hours.push({
			index: i,
			label: `${String(h).padStart(2, '0')}:00`,
			minuteOffset: i * 60
		});
	}

	return {
		startMinute,
		totalMinutes: spanHours * 60,
		hours
	};
}

export function layoutWeekDayBlocks(
	items: UnifiedCalendarItem[],
	startMinute: number,
	totalMinutes: number,
	hourHeightPx: number
): PositionedTimeBlock[] {
	interface Entry {
		item: UnifiedCalendarItem;
		start: number;
		end: number;
		col: number;
	}

	const entries: Entry[] = [];
	for (const item of items) {
		if (!item.time) continue;
		const rawStart = parseHmToMinutes(item.time, -1);
		if (rawStart < 0) continue;
		let offset = rawStart - startMinute;
		if (offset < 0) offset += 1440;
		if (offset >= totalMinutes) continue;
		const dur = Math.max(15, item.durationMinutes ?? 30);
		const end = Math.min(totalMinutes, offset + dur);
		entries.push({ item, start: offset, end, col: 0 });
	}

	entries.sort((a, b) => a.start - b.start || a.end - b.end);

	// Group into overlapping clusters and assign greedy columns
	const positioned: PositionedTimeBlock[] = [];
	let i = 0;
	while (i < entries.length) {
		const cluster: Entry[] = [entries[i]];
		let clusterEnd = entries[i].end;
		let j = i + 1;
		while (j < entries.length && entries[j].start < clusterEnd) {
			cluster.push(entries[j]);
			clusterEnd = Math.max(clusterEnd, entries[j].end);
			j++;
		}

		const colEnds: number[] = [];
		for (const e of cluster) {
			let placed = false;
			for (let c = 0; c < colEnds.length; c++) {
				if (colEnds[c] <= e.start) {
					e.col = c;
					colEnds[c] = e.end;
					placed = true;
					break;
				}
			}
			if (!placed) {
				e.col = colEnds.length;
				colEnds.push(e.end);
			}
		}

		const totalCols = Math.max(1, colEnds.length);
		for (const e of cluster) {
			const topPx = (e.start / 60) * hourHeightPx;
			const heightPx = Math.max(22, ((e.end - e.start) / 60) * hourHeightPx - 2);
			positioned.push({
				item: e.item,
				topPx,
				heightPx,
				col: e.col,
				totalCols
			});
		}

		i = j;
	}

	return positioned;
}

export function buildFilteredDayItems(
	day: CalendarDayView,
	filters: CalendarFilters
): { scheduled: UnifiedCalendarItem[]; anytime: UnifiedCalendarItem[] } {
	const hasSearch = filters.searchQuery.trim() !== '';

	const matches = (item: UnifiedCalendarItem): boolean => {
		if (!filters.showRoutines && item.kind === 'ROUTINE') return false;
		if (filters.selectedType !== 'all' && item.filterGroup !== filters.selectedType) return false;
		if (filters.selectedCategoryId !== 'all' && item.categoryId !== filters.selectedCategoryId) {
			return false;
		}
		if (
			hasSearch &&
			!fuzzyMatchFields(
				[item.title, item.activityName, item.categoryName, item.rawRoutine?.sessionGroup],
				filters.searchQuery
			)
		) {
			return false;
		}
		return true;
	};

	const all: UnifiedCalendarItem[] = [];
	const uidCounts = new Map<string, number>();
	const uniqueUid = (baseUid: string): string => {
		const count = uidCounts.get(baseUid) ?? 0;
		uidCounts.set(baseUid, count + 1);
		return count === 0 ? baseUid : `${baseUid}:${count}`;
	};

	for (const wt of day.workTargets) {
		const item: UnifiedCalendarItem = {
			uid: `wb:${wt.id}`,
			kind: 'WORK_BLOCK',
			filterGroup: 'WORK',
			date: day.date,
			title: wt.title,
			time: wt.startTime,
			durationMinutes: wt.plannedMinutes,
			completed: false,
			isOverdue: false,
			focusLevel: wt.focusLevel,
			categoryId: wt.categoryId,
			categoryName: wt.categoryName,
			categoryIcon: wt.categoryIcon,
			activityId: wt.activityId,
			activityName: wt.activityName,
			canRescheduleDate: true,
			planItemId: wt.id,
			rawWorkBlock: wt
		};
		if (matches(item)) all.push(item);
	}

	for (const todo of day.plannedTodos) {
		const item: UnifiedCalendarItem = {
			uid: `todo:${todo.id}`,
			kind: 'TODO',
			filterGroup: 'WORK',
			date: day.date,
			title: todo.title,
			time: todo.preferredTime,
			durationMinutes: todo.estimatedMinutes,
			completed: todo.status === 'DONE',
			isOverdue: false,
			focusLevel: todo.focusLevel,
			categoryId: todo.categoryId ?? null,
			categoryName: todo.categoryName,
			categoryIcon: todo.categoryIcon,
			activityId: todo.activityId,
			activityName: todo.activityName,
			canRescheduleDate: todo.status !== 'DONE',
			rawTodo: todo
		};
		if (matches(item)) all.push(item);
	}

	for (const ev of day.events) {
		const item: UnifiedCalendarItem = {
			uid: `ev:${ev.id}`,
			kind: 'EVENT',
			filterGroup: 'EVENT',
			date: day.date,
			title: ev.title,
			time: ev.startTime,
			durationMinutes: ev.plannedMinutes,
			completed: ev.completed,
			isOverdue: false,
			focusLevel: ev.focusLevel,
			categoryId: ev.categoryId,
			categoryName: ev.categoryName,
			categoryIcon: ev.categoryIcon,
			activityId: null,
			activityName: null,
			canRescheduleDate: true,
			planItemId: ev.id,
			rawEvent: ev
		};
		if (matches(item)) all.push(item);
	}

	for (const r of day.routines) {
		const canMove =
			r.status === 'PROJECTED_FUTURE' || r.status === 'DUE_TODAY' || r.status === 'OVERDUE';
		const item: UnifiedCalendarItem = {
			uid: uniqueUid(`rt:${r.routineId}:${r.status}`),
			kind: 'ROUTINE',
			filterGroup: 'ROUTINE',
			date: day.date,
			title: r.name,
			time: r.preferredTime,
			durationMinutes: r.estimatedMinutes,
			completed: r.status === 'COMPLETED',
			isOverdue: r.status === 'OVERDUE',
			focusLevel: r.focusLevel,
			categoryId: r.categoryId,
			categoryName: r.categoryName,
			categoryIcon: r.categoryIcon,
			activityId: null,
			activityName: null,
			canRescheduleDate: canMove,
			rawRoutine: r
		};
		if (matches(item)) all.push(item);
	}

	const scheduled = all
		.filter((i) => i.time !== null)
		.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title));

	const anytime = all
		.filter((i) => i.time === null)
		.sort((a, b) => Number(a.completed) - Number(b.completed) || a.title.localeCompare(b.title));

	return { scheduled, anytime };
}
