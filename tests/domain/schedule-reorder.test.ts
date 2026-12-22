import { describe, expect, test } from 'bun:test';
import {
	computeAdjacentSwapSchedule,
	computeCascadeSchedule,
	computeDayReflowSchedule,
	computeDirectSwapSchedule,
	getCascadeCandidates,
	type SchedulableItem
} from '../../src/lib/domain/schedule-reorder.js';
import { detectTimeBlockOverlaps } from '../../src/lib/server/domain/planner.js';

function makeItem(
	id: string,
	time: string | null,
	estimatedMinutes: number | null = 30,
	kind: 'TODO' | 'PLAN' | 'ROUTINE' = 'TODO',
	isFixedByDefault = false
): SchedulableItem {
	return {
		rowId: `${kind.toLowerCase()}:${id}`,
		kind,
		entityId: id,
		title: `Task ${id}`,
		time,
		estimatedMinutes,
		isFixedByDefault
	};
}

describe('schedule-reorder domain algorithms', () => {
	test('ripple cascade pushes overlapping tasks and stops at free buffer gaps', () => {
		const items = [
			makeItem('a', '14:00', 30),
			makeItem('b', '14:30', 30),
			makeItem('c', '17:00', 30),
			makeItem('shave', '21:00', 20, 'ROUTINE')
		];

		const changes = computeCascadeSchedule(items, 'routine:shave', '14:00');
		expect(changes).toEqual([
			{
				rowId: 'routine:shave',
				kind: 'ROUTINE',
				entityId: 'shave',
				title: 'Task shave',
				previousTime: '21:00',
				newTime: '14:00'
			},
			{
				rowId: 'todo:a',
				kind: 'TODO',
				entityId: 'a',
				title: 'Task a',
				previousTime: '14:00',
				newTime: '14:20'
			},
			{
				rowId: 'todo:b',
				kind: 'TODO',
				entityId: 'b',
				title: 'Task b',
				previousTime: '14:30',
				newTime: '14:50'
			}
		]);
	});

	test('ripple cascade routes movable tasks around fixed anchors (e.g. Dinner)', () => {
		const items = [
			makeItem('a', '14:00', 30),
			makeItem('b', '14:30', 30),
			makeItem('dinner', '15:00', 60, 'PLAN', true),
			makeItem('c', '16:30', 30),
			makeItem('shave', '21:00', 20, 'ROUTINE')
		];

		const fixed = new Set(['plan:dinner']);
		const changes = computeCascadeSchedule(items, 'routine:shave', '14:00', {
			fixedRowIds: fixed
		});

		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['routine:shave', '14:00'],
			['todo:a', '14:20'],
			['todo:b', '16:00']
		]);
	});

	test('pack mode packs movable items tightly while respecting fixed anchors', () => {
		const items = [
			makeItem('a', '14:00', 30),
			makeItem('b', '15:30', 30),
			makeItem('c', '17:00', 30)
		];

		const changes = computeCascadeSchedule(items, 'todo:a', '14:00', { mode: 'pack' });
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:b', '14:30'],
			['todo:c', '15:00']
		]);
	});

	test('adjacent swap recalculates contiguous tasks cleanly without overlap', () => {
		const items = [makeItem('a', '14:00', 30), makeItem('b', '14:30', 15)];

		const changes = computeAdjacentSwapSchedule(items, 'todo:b', -1);
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:b', '14:00'],
			['todo:a', '14:15']
		]);
	});

	test('adjacent swap preserves gap when tasks were not contiguous', () => {
		const items = [makeItem('a', '14:00', 30), makeItem('b', '16:00', 15)];

		const changes = computeAdjacentSwapSchedule(items, 'todo:a', 1);
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:b', '14:00'],
			['todo:a', '16:00']
		]);
	});

	test('direct swap exchanges time between scheduled and flexible items', () => {
		const scheduled = makeItem('a', '14:00', 30);
		const flexible = makeItem('b', null, 45);

		const changes = computeDirectSwapSchedule(scheduled, flexible);
		expect(changes.map((c) => [c.rowId, c.previousTime, c.newTime])).toEqual([
			['todo:a', '14:00', null],
			['todo:b', null, '14:00']
		]);
	});

	test('getCascadeCandidates respects day-cycle rollover past midnight', () => {
		const items = [
			makeItem('late', '23:30', 30),
			makeItem('afterMidnight', '00:15', 20),
			makeItem('morning', '09:00', 30)
		];

		// rolloverMinutes = 180 (03:00): 00:15 is treated as after 23:30
		const candidates = getCascadeCandidates(items, 'todo:late', '23:30', 180);
		expect(candidates.map((c) => c.rowId)).toEqual(['todo:afterMidnight']);
	});

	test('day reflow pulls overdue tasks to startTime, compacts gaps, and respects fixed anchors', () => {
		const items = [
			makeItem('late1', '14:00', 30),
			makeItem('late2', '15:00', 30),
			makeItem('dinner', '17:00', 60, 'PLAN', true),
			makeItem('evening', '20:00', 30)
		];

		const packChanges = computeDayReflowSchedule(items, '16:30', {
			fixedRowIds: new Set(['plan:dinner']),
			mode: 'pack'
		});
		expect(packChanges.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:late1', '16:30'],
			['todo:late2', '18:00'],
			['todo:evening', '18:30']
		]);

		const rippleChanges = computeDayReflowSchedule(items, '16:30', {
			fixedRowIds: new Set(['plan:dinner']),
			mode: 'ripple'
		});
		expect(rippleChanges.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:late1', '16:30'],
			['todo:late2', '18:00']
		]);
	});

	test('allowOverlap tasks move as a parallel cluster and do not trigger overlap warnings', () => {
		const camomilla: SchedulableItem = {
			...makeItem('camomilla', '22:00', 15, 'ROUTINE'),
			allowOverlap: true
		};
		const planTomorrow = makeItem('plan', '22:00', 20, 'ROUTINE');
		const sleep = makeItem('sleep', '22:20', 10, 'ROUTINE');

		// No overlap warning when one item has allowOverlap = true
		const overlaps = detectTimeBlockOverlaps(
			[
				{ id: '1', title: 'Camomilla', time: '22:00', estimatedMinutes: 15, allowOverlap: true },
				{
					id: '2',
					title: 'Plan tomorrow',
					time: '22:00',
					estimatedMinutes: 20,
					allowOverlap: false
				}
			],
			0
		);
		expect(overlaps.size).toBe(0);

		// Reflowing from 22:30 keeps Camomilla & Plan tomorrow synced at 22:30, and places sleep at 22:50 (max(15,20)=20m)
		const changes = computeDayReflowSchedule([camomilla, planTomorrow, sleep], '22:30', {
			mode: 'pack'
		});
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['routine:camomilla', '22:30'],
			['routine:plan', '22:30'],
			['routine:sleep', '22:50']
		]);
	});

	test('pure allowOverlap tasks do not push subsequent exclusive tasks', () => {
		const laundry: SchedulableItem = {
			...makeItem('laundry', '10:00', 120, 'ROUTINE'),
			allowOverlap: true
		};
		const code = makeItem('code', '10:30', 60);

		const changes = computeDayReflowSchedule([laundry, code], '10:00', { mode: 'pack' });
		// Laundry stays at 10:00 and does NOT push Code to 12:00
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([['todo:code', '10:00']]);
	});

	test('parallel clusters keep at most one exclusive task regardless of input order', () => {
		const taskA = makeItem('a', '10:00', 30);
		const laundry: SchedulableItem = {
			...makeItem('laundry', '10:00', 120, 'ROUTINE'),
			allowOverlap: true
		};
		const taskB = makeItem('b', '10:00', 30);

		const changes = computeDayReflowSchedule([taskA, laundry, taskB], '11:00', { mode: 'pack' });
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['routine:laundry', '11:00'],
			['todo:a', '11:00'],
			['todo:b', '11:30']
		]);
	});

	test('cascade routes pushed movable items around fixed anchors already in progress', () => {
		const meeting = makeItem('meeting', '14:00', 120, 'PLAN', true); // 14:00-16:00
		const taskA = makeItem('a', '13:00', 30);
		const taskB = makeItem('b', '14:45', 30);

		// User manually puts Task A at 14:30 -> Task A stays at 14:30,
		// while pushed Task B jumps around the in-progress fixed meeting to 16:00
		const changes = computeCascadeSchedule([meeting, taskA, taskB], 'todo:a', '14:30', {
			fixedRowIds: new Set(['plan:meeting'])
		});
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([
			['todo:a', '14:30'],
			['todo:b', '16:00']
		]);
	});

	test('clamps overflow past end of logical day with overflowsDay flag instead of wrapping to morning', () => {
		// Standard day (rollover = 0): day ends at 23:59
		const standardChanges = computeCascadeSchedule(
			[makeItem('a', '23:30', 60), makeItem('b', '23:45', 30)],
			'todo:a',
			'23:30'
		);
		expect(standardChanges).toEqual([
			{
				rowId: 'todo:b',
				kind: 'TODO',
				entityId: 'b',
				title: 'Task b',
				previousTime: '23:45',
				newTime: '23:59',
				overflowsDay: true
			}
		]);

		// Overnight day (rollover = 240 -> 04:00): 01:00 is valid, overflow clamps at 03:59
		const overnightValid = computeCascadeSchedule(
			[makeItem('a', '23:30', 60), makeItem('b', '00:15', 30)],
			'todo:a',
			'23:30',
			{ rolloverMinutes: 240 }
		);
		expect(overnightValid.map((c) => [c.rowId, c.newTime, c.overflowsDay])).toEqual([
			['todo:b', '00:30', undefined]
		]);

		const overnightOverflow = computeCascadeSchedule(
			[makeItem('a', '03:30', 60), makeItem('b', '03:45', 30)],
			'todo:a',
			'03:30',
			{ rolloverMinutes: 240 }
		);
		expect(overnightOverflow.map((c) => [c.rowId, c.newTime, c.overflowsDay])).toEqual([
			['todo:b', '03:59', true]
		]);
	});

	test('fractional positive durations round up with Math.ceil instead of collapsing to 0', () => {
		const changes = computeCascadeSchedule(
			[makeItem('a', '10:00', 0.4), makeItem('b', '10:00', 10)],
			'todo:a',
			'10:00'
		);
		expect(changes.map((c) => [c.rowId, c.newTime])).toEqual([['todo:b', '10:01']]);
	});
});
