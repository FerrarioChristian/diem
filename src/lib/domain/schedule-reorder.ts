export type ScheduleItemKind = 'TODO' | 'PLAN' | 'ROUTINE';

export interface SchedulableItem {
	rowId: string;
	kind: ScheduleItemKind;
	entityId: string;
	title: string;
	time: string | null;
	estimatedMinutes: number | null;
	isFixedByDefault?: boolean;
	allowOverlap?: boolean;
}

export interface ScheduleTimeChange {
	rowId: string;
	kind: ScheduleItemKind;
	entityId: string;
	title: string;
	previousTime: string | null;
	newTime: string | null;
	overflowsDay?: boolean;
}

export interface CascadeOptions {
	fixedRowIds?: ReadonlySet<string>;
	rolloverMinutes?: number;
	mode?: 'ripple' | 'pack';
}

export function parseHmToMinutes(hm: string | null | undefined): number | null {
	if (!hm) return null;
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hm.trim());
	if (!match) return null;
	return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToHm(totalMinutes: number): string {
	const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
	const h = Math.floor(normalized / 60);
	const m = normalized % 60;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function toDayCycleOffset(hm: string, rolloverMinutes = 0): number {
	const raw = parseHmToMinutes(hm);
	if (raw === null) return 0;
	return raw < rolloverMinutes ? raw + 1440 : raw;
}

export function getEffectiveDurationMinutes(estimatedMinutes: number | null | undefined): number {
	return estimatedMinutes !== null && estimatedMinutes !== undefined && estimatedMinutes > 0
		? Math.ceil(estimatedMinutes)
		: 30;
}

/**
 * Returns all other scheduled items starting at or after `newTime` (within the active day cycle),
 * sorted chronologically. Used to populate the fixed/movable checklist in TimePromptDialog.
 */
export function getCascadeCandidates(
	items: readonly SchedulableItem[],
	targetRowId: string,
	newTime: string,
	rolloverMinutes = 0
): SchedulableItem[] {
	if (parseHmToMinutes(newTime) === null) return [];
	const targetStart = toDayCycleOffset(newTime, rolloverMinutes);

	return items
		.filter((item) => {
			if (item.rowId === targetRowId || !item.time) return false;
			if (parseHmToMinutes(item.time) === null) return false;
			return toDayCycleOffset(item.time, rolloverMinutes) >= targetStart;
		})
		.sort(
			(a, b) =>
				toDayCycleOffset(a.time!, rolloverMinutes) - toDayCycleOffset(b.time!, rolloverMinutes)
		);
}

interface MovableEntry {
	item: SchedulableItem;
	origStart: number;
	dur: number;
}

interface MovableCluster {
	entries: MovableEntry[];
	origStart: number;
	effectiveDur: number;
	allAllowOverlap: boolean;
}

function groupIntoParallelClusters(movable: readonly MovableEntry[]): MovableCluster[] {
	const clusters: MovableCluster[] = [];
	let i = 0;

	while (i < movable.length) {
		const start = movable[i].origStart;
		const bucket: MovableEntry[] = [];
		while (i < movable.length && movable[i].origStart === start) {
			bucket.push(movable[i]);
			i++;
		}

		const overlapEntries = bucket.filter((e) => Boolean(e.item.allowOverlap));
		const exclusiveEntries = bucket.filter((e) => !e.item.allowOverlap);

		if (overlapEntries.length > 0 && exclusiveEntries.length > 0) {
			// Pair all overlap-friendly tasks with at most the first exclusive task;
			// any additional exclusive tasks must be scheduled sequentially in their own clusters.
			const [firstExclusive, ...restExclusive] = exclusiveEntries;
			clusters.push({
				entries: [...overlapEntries, firstExclusive],
				origStart: start,
				effectiveDur: firstExclusive.dur,
				allAllowOverlap: false
			});
			for (const extra of restExclusive) {
				clusters.push({
					entries: [extra],
					origStart: start,
					effectiveDur: extra.dur,
					allAllowOverlap: false
				});
			}
		} else if (overlapEntries.length > 0) {
			clusters.push({
				entries: overlapEntries,
				origStart: start,
				effectiveDur: Math.max(...overlapEntries.map((e) => e.dur)),
				allAllowOverlap: true
			});
		} else {
			for (const entry of exclusiveEntries) {
				clusters.push({
					entries: [entry],
					origStart: start,
					effectiveDur: entry.dur,
					allAllowOverlap: false
				});
			}
		}
	}

	return clusters;
}

function placeMovableClusters(
	movable: readonly MovableEntry[],
	fixedIntervals: ReadonlyArray<{ start: number; end: number; allowOverlap: boolean }>,
	initialCursor: number,
	mode: 'ripple' | 'pack',
	rolloverMinutes = 0
): ScheduleTimeChange[] {
	const clusters = groupIntoParallelClusters(movable);
	const changes: ScheduleTimeChange[] = [];
	const dayEndExclusive = rolloverMinutes + 1440;
	const maxStart = dayEndExclusive - 1;
	let cursor = initialCursor;

	for (const cluster of clusters) {
		let start = mode === 'pack' ? cursor : Math.max(cluster.origStart, cursor);

		if (!cluster.allAllowOverlap) {
			let adjusted = true;
			while (adjusted) {
				adjusted = false;
				for (const anchor of fixedIntervals) {
					if (anchor.allowOverlap) continue;
					if (start < anchor.end && anchor.start < start + cluster.effectiveDur) {
						start = anchor.end;
						adjusted = true;
						break;
					}
				}
			}
			cursor = Math.max(cursor, start + cluster.effectiveDur);
		}

		const overflowsDay = start >= dayEndExclusive;
		const clampedStart = overflowsDay ? maxStart : start;
		const nextHm = formatMinutesToHm(clampedStart);
		for (const entry of cluster.entries) {
			if (nextHm !== entry.item.time || overflowsDay) {
				changes.push({
					rowId: entry.item.rowId,
					kind: entry.item.kind,
					entityId: entry.item.entityId,
					title: entry.item.title,
					previousTime: entry.item.time,
					newTime: nextHm,
					...(overflowsDay ? { overflowsDay: true } : {})
				});
			}
		}
	}

	return changes;
}

/**
 * Computes time updates when moving `targetRowId` to `newTime` and cascading subsequent
 * movable items around any fixed anchors (`fixedRowIds`).
 *
 * In `ripple` mode (default), items are pushed only when they overlap the preceding block,
 * stopping naturally at free buffer gaps. In `pack` mode, movable items are packed back-to-back.
 * Items sharing the same start time where at least one has `allowOverlap` move together as a
 * parallel cluster using `max(duration)` instead of summing durations.
 */
export function computeCascadeSchedule(
	items: readonly SchedulableItem[],
	targetRowId: string,
	newTime: string,
	options: CascadeOptions = {}
): ScheduleTimeChange[] {
	const { fixedRowIds = new Set<string>(), rolloverMinutes = 0, mode = 'ripple' } = options;
	const target = items.find((i) => i.rowId === targetRowId);
	if (!target || parseHmToMinutes(newTime) === null) return [];

	const targetStart = toDayCycleOffset(newTime, rolloverMinutes);
	const targetDur = getEffectiveDurationMinutes(target.estimatedMinutes);
	const targetEnd = target.allowOverlap ? targetStart : targetStart + targetDur;

	const changes: ScheduleTimeChange[] = [];
	if (target.time !== newTime) {
		changes.push({
			rowId: target.rowId,
			kind: target.kind,
			entityId: target.entityId,
			title: target.title,
			previousTime: target.time,
			newTime
		});
	}

	const candidates = getCascadeCandidates(items, targetRowId, newTime, rolloverMinutes);
	if (candidates.length === 0) return changes;

	const fixedIntervals: Array<{ start: number; end: number; allowOverlap: boolean }> = [];
	const movable: MovableEntry[] = [];

	// Include fixed anchors that started BEFORE `newTime` but are still in progress past `targetStart`
	for (const item of items) {
		if (item.rowId === targetRowId || !item.time || !fixedRowIds.has(item.rowId)) continue;
		if (parseHmToMinutes(item.time) === null) continue;
		const origStart = toDayCycleOffset(item.time, rolloverMinutes);
		const dur = getEffectiveDurationMinutes(item.estimatedMinutes);
		if (origStart < targetStart && origStart + dur > targetStart) {
			fixedIntervals.push({
				start: origStart,
				end: origStart + dur,
				allowOverlap: Boolean(item.allowOverlap)
			});
		}
	}

	for (const item of candidates) {
		const origStart = toDayCycleOffset(item.time!, rolloverMinutes);
		const dur = getEffectiveDurationMinutes(item.estimatedMinutes);
		if (fixedRowIds.has(item.rowId)) {
			fixedIntervals.push({
				start: origStart,
				end: origStart + dur,
				allowOverlap: Boolean(item.allowOverlap)
			});
		} else {
			movable.push({ item, origStart, dur });
		}
	}

	fixedIntervals.sort((a, b) => a.start - b.start);

	changes.push(...placeMovableClusters(movable, fixedIntervals, targetEnd, mode, rolloverMinutes));
	return changes;
}

/**
 * Reflows all scheduled items for a day starting from `startTime` (e.g. current time on Today
 * to pull overdue tasks forward, or the first task / wake time on Tomorrow).
 *
 * - Items in `fixedRowIds` stay anchored at their original times.
 * - Movable items are ordered chronologically and placed starting from `startTime`.
 * - In `pack` mode (default), movable items are packed back-to-back around fixed anchors.
 * - In `ripple` mode, existing free gaps are preserved and items only shift if they fall
 *   before `startTime` or collide with a preceding block.
 */
export function computeDayReflowSchedule(
	items: readonly SchedulableItem[],
	startTime: string,
	options: CascadeOptions = {}
): ScheduleTimeChange[] {
	const { fixedRowIds = new Set<string>(), rolloverMinutes = 0, mode = 'pack' } = options;
	if (parseHmToMinutes(startTime) === null) return [];

	const anchorStart = toDayCycleOffset(startTime, rolloverMinutes);
	const scheduled = items
		.filter((i) => i.time !== null && parseHmToMinutes(i.time) !== null)
		.sort(
			(a, b) =>
				toDayCycleOffset(a.time!, rolloverMinutes) - toDayCycleOffset(b.time!, rolloverMinutes)
		);

	if (scheduled.length === 0) return [];

	const fixedIntervals: Array<{ start: number; end: number; allowOverlap: boolean }> = [];
	const movable: MovableEntry[] = [];

	for (const item of scheduled) {
		const origStart = toDayCycleOffset(item.time!, rolloverMinutes);
		const dur = getEffectiveDurationMinutes(item.estimatedMinutes);
		if (fixedRowIds.has(item.rowId)) {
			fixedIntervals.push({
				start: origStart,
				end: origStart + dur,
				allowOverlap: Boolean(item.allowOverlap)
			});
		} else {
			movable.push({ item, origStart, dur });
		}
	}

	fixedIntervals.sort((a, b) => a.start - b.start);

	return placeMovableClusters(movable, fixedIntervals, anchorStart, mode, rolloverMinutes);
}

/**
 * Swaps two adjacent scheduled items in chronological order.
 * If the two items were contiguous or overlapping, recalculates the second item's start
 * right after the moved item so they stay tightly packed without overlap.
 */
export function computeAdjacentSwapSchedule(
	scheduledItems: readonly SchedulableItem[],
	targetRowId: string,
	direction: -1 | 1,
	rolloverMinutes = 0
): ScheduleTimeChange[] {
	const valid = scheduledItems
		.filter((i) => i.time !== null && parseHmToMinutes(i.time) !== null)
		.sort(
			(a, b) =>
				toDayCycleOffset(a.time!, rolloverMinutes) - toDayCycleOffset(b.time!, rolloverMinutes)
		);

	const idx = valid.findIndex((i) => i.rowId === targetRowId);
	if (idx < 0) return [];
	const neighborIdx = idx + direction;
	if (neighborIdx < 0 || neighborIdx >= valid.length) return [];

	const first = valid[Math.min(idx, neighborIdx)];
	const second = valid[Math.max(idx, neighborIdx)];

	return computeDirectSwapSchedule(first, second, rolloverMinutes);
}

/**
 * Swaps any two items (scheduled ↔ scheduled, or scheduled ↔ flexible).
 */
export function computeDirectSwapSchedule(
	itemA: SchedulableItem,
	itemB: SchedulableItem,
	rolloverMinutes = 0
): ScheduleTimeChange[] {
	if (itemA.rowId === itemB.rowId) return [];

	const aValid = itemA.time !== null && parseHmToMinutes(itemA.time) !== null;
	const bValid = itemB.time !== null && parseHmToMinutes(itemB.time) !== null;

	if (!aValid && !bValid) return [];

	if (aValid && bValid) {
		const aStart = toDayCycleOffset(itemA.time!, rolloverMinutes);
		const bStart = toDayCycleOffset(itemB.time!, rolloverMinutes);
		const [first, firstStart, second, secondStart] =
			aStart <= bStart ? [itemA, aStart, itemB, bStart] : [itemB, bStart, itemA, aStart];

		const firstDur = getEffectiveDurationMinutes(first.estimatedMinutes);
		const secondDur = getEffectiveDurationMinutes(second.estimatedMinutes);
		const wasContiguous = secondStart <= firstStart + firstDur;

		const secondNewHm = first.time!;
		const firstNewStart = wasContiguous
			? firstStart + secondDur
			: Math.max(secondStart, firstStart + secondDur);
		const firstNewHm = formatMinutesToHm(firstNewStart);

		const changes: ScheduleTimeChange[] = [];
		if (second.time !== secondNewHm) {
			changes.push({
				rowId: second.rowId,
				kind: second.kind,
				entityId: second.entityId,
				title: second.title,
				previousTime: second.time,
				newTime: secondNewHm
			});
		}
		if (first.time !== firstNewHm) {
			changes.push({
				rowId: first.rowId,
				kind: first.kind,
				entityId: first.entityId,
				title: first.title,
				previousTime: first.time,
				newTime: firstNewHm
			});
		}
		return changes;
	}

	// One scheduled, one flexible: exchange their times directly
	return [
		{
			rowId: itemA.rowId,
			kind: itemA.kind,
			entityId: itemA.entityId,
			title: itemA.title,
			previousTime: itemA.time,
			newTime: itemB.time
		},
		{
			rowId: itemB.rowId,
			kind: itemB.kind,
			entityId: itemB.entityId,
			title: itemB.title,
			previousTime: itemB.time,
			newTime: itemA.time
		}
	];
}
