import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

const ISOLATED_DB_URL =
	process.env.TEST_DATABASE_URL ||
	'postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval';

// Force the lazy Drizzle proxy in #lib/server/db/index.ts to connect ONLY to the isolated test DB.
process.env.DATABASE_URL = ISOLATED_DB_URL;

import { db, getPgClient } from '#lib/server/db/index.js';
import {
	activeTimers,
	activitySessions,
	routineChecklistItems,
	users
} from '#lib/server/db/schema.js';
import {
	createActivity,
	deleteActivity,
	getActivityDetails,
	setActivityArchived,
	toggleActivityFavorite,
	updateActivity
} from '#lib/server/services/activity.service.js';
import {
	createPlanItem,
	deletePlanItem,
	reschedulePlanItem,
	togglePlanItem,
	updatePlanItem
} from '#lib/server/services/calendar.service.js';
import {
	createCategory,
	deleteCategory,
	updateCategory
} from '#lib/server/services/category.service.js';
import {
	listActiveRoutineTimers,
	mutateRoutineTimer
} from '#lib/server/services/routine-timer.service.js';
import {
	createRoutine,
	deleteRoutine,
	postponeRoutine,
	updateRoutine,
	updateRoutineEstimate
} from '#lib/server/services/routine.mutations.js';
import {
	listActiveSessions,
	pauseSessionTimer,
	resumeSessionTimer,
	startActivitySession,
	stopActivitySession,
	updateSessionPomodoro
} from '#lib/server/services/session.service.js';
import {
	createTodo,
	deleteTodo,
	getTodoDetails,
	toggleTodoStatus,
	updateTodo
} from '#lib/server/services/todo.service.js';

let userAId = '';
let userBId = '';

beforeAll(async () => {
	await migrate(db, { migrationsFolder: './drizzle' });

	const suffix = randomUUID().slice(0, 8);
	const [uA] = await db
		.insert(users)
		.values({
			username: `test_user_a_${suffix}`,
			passwordHash: 'not-a-real-login-hash',
			timezone: 'Europe/Rome'
		})
		.returning({ id: users.id });
	const [uB] = await db
		.insert(users)
		.values({
			username: `test_user_b_${suffix}`,
			passwordHash: 'not-a-real-login-hash',
			timezone: 'Europe/Rome'
		})
		.returning({ id: users.id });

	userAId = uA.id;
	userBId = uB.id;
});

afterAll(async () => {
	try {
		if (userAId) await db.delete(users).where(eq(users.id, userAId));
		if (userBId) await db.delete(users).where(eq(users.id, userBId));
	} finally {
		await getPgClient().end();
	}
});

describe('multi-tenant anti-IDOR isolation', () => {
	test('User B cannot read, mutate, archive, or delete User A entities or hijack FKs', async () => {
		const catRes = await createCategory(userAId, {
			name: `Secret Cat ${randomUUID().slice(0, 6)}`,
			color: 'blue',
			icon: 'folder'
		});
		expect(catRes.ok).toBe(true);
		if (!catRes.ok) return;

		const actA = await createActivity(userAId, {
			name: 'User A Deep Work',
			categoryId: catRes.id,
			focusLevel: 'HIGH'
		});

		const todoA = await createTodo(userAId, actA.id, {
			title: 'User A Confidential Todo'
		});
		expect(todoA.ok).toBe(true);
		if (!todoA.ok) return;

		const routineA = await createRoutine(userAId, {
			name: 'User A Routine',
			categoryId: catRes.id,
			activityId: actA.id,
			estimatedMinutes: 15,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: ['Step 1', 'Step 2']
		});

		const planA = await createPlanItem(userAId, {
			date: '2026-12-22',
			title: 'User A Event',
			itemType: 'EVENT',
			plannedMinutes: 30,
			categoryId: catRes.id
		});

		// Cross-tenant reads must return null
		expect(await getActivityDetails(userBId, actA.id, 'Europe/Rome')).toBeNull();
		expect(await getTodoDetails(userBId, todoA.id)).toBeNull();

		// Cross-tenant category mutations must fail with NOT_FOUND
		expect(
			await updateCategory(userBId, catRes.id, { name: 'Hacked', color: 'violet', icon: 'folder' })
		).toEqual({ ok: false, error: 'NOT_FOUND' });
		expect(await deleteCategory(userBId, catRes.id)).toEqual({ ok: false, error: 'NOT_FOUND' });

		// Cross-tenant activity mutations must fail with NOT_FOUND
		expect(await updateActivity(userBId, actA.id, { name: 'Hacked' })).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await toggleActivityFavorite(userBId, actA.id)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await setActivityArchived(userBId, actA.id, true)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await deleteActivity(userBId, actA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });

		// Cross-tenant todo mutations must fail
		expect(await createTodo(userBId, actA.id, { title: 'Injected' })).toEqual({
			ok: false,
			error: 'ACTIVITY_NOT_FOUND'
		});
		expect(await updateTodo(userBId, todoA.id, { title: 'Hacked' })).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await toggleTodoStatus(userBId, todoA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });
		expect(await deleteTodo(userBId, todoA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });

		// Cross-tenant routine & routine timer mutations must fail with NOT_FOUND
		expect(await updateRoutineEstimate(userBId, routineA.id, 99)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await postponeRoutine(userBId, routineA.id, '2026-12-30')).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await deleteRoutine(userBId, routineA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });
		expect(
			await mutateRoutineTimer(userBId, routineA.id, { action: 'start', mode: 'stopwatch' })
		).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});

		// Cross-tenant plan item mutations must fail with NOT_FOUND
		expect(
			await updatePlanItem(userBId, planA.id, {
				date: '2026-12-22',
				title: 'Hacked',
				itemType: 'EVENT'
			})
		).toEqual({ ok: false, error: 'NOT_FOUND' });
		expect(await reschedulePlanItem(userBId, planA.id, { date: '2026-12-25' })).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await togglePlanItem(userBId, planA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });
		expect(await deletePlanItem(userBId, planA.id)).toEqual({ ok: false, error: 'NOT_FOUND' });

		// Cross-tenant FK reference when User B creates own activity must strip unowned categoryId
		const actB = await createActivity(userBId, {
			name: 'User B Own Activity',
			categoryId: catRes.id
		});
		const actBDetails = await getActivityDetails(userBId, actB.id, 'Europe/Rome');
		expect(actBDetails?.categoryId).toBeNull();

		// Cross-tenant session start/stop on User A's activity must fail
		expect(await startActivitySession(userBId, actA.id)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		const startA = await startActivitySession(userAId, actA.id);
		expect(startA.ok).toBe(true);
		expect(await pauseSessionTimer(userBId, actA.id)).toEqual({ ok: false, error: 'NOT_ACTIVE' });
		expect(await stopActivitySession(userBId, actA.id)).toEqual({ ok: false, error: 'NOT_ACTIVE' });
		expect(await listActiveSessions(userBId)).toHaveLength(0);

		// Cleanup active session for User A
		expect((await stopActivitySession(userAId, actA.id)).ok).toBe(true);
	});
});

describe('unified timer segments, archive stop, and routine checklist UUID preservation', () => {
	test('start -> pause -> resume -> stop records 2 distinct closed segments and removes active_timer', async () => {
		const act = await createActivity(userAId, { name: 'Segment Tracking Test' });

		const started = await startActivitySession(userAId, act.id);
		expect(started.ok).toBe(true);

		const paused = await pauseSessionTimer(userAId, act.id);
		expect(paused.ok).toBe(true);

		// While paused, active_timer stays alive with segmentStartedAt = null and 1 closed segment
		const activeWhilePaused = await listActiveSessions(userAId);
		const pausedView = activeWhilePaused.find((s) => s.activityId === act.id);
		expect(pausedView).toBeDefined();
		expect(pausedView?.segmentStartedAt).toBeNull();

		const resumed = await resumeSessionTimer(userAId, act.id);
		expect(resumed.ok).toBe(true);

		const stopped = await stopActivitySession(userAId, act.id);
		expect(stopped.ok).toBe(true);

		const remainingTimers = await db
			.select()
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(remainingTimers).toHaveLength(0);

		const segments = await db
			.select()
			.from(activitySessions)
			.where(eq(activitySessions.activityId, act.id));
		expect(segments).toHaveLength(2);
		for (const seg of segments) {
			expect(seg.endAt).not.toBeNull();
		}
	});

	test('setActivityArchived(true) automatically stops any running timer and closes open session', async () => {
		const act = await createActivity(userAId, { name: 'Archive While Running' });

		const started = await startActivitySession(userAId, act.id);
		expect(started.ok).toBe(true);

		const archived = await setActivityArchived(userAId, act.id, true);
		expect(archived).toEqual({ ok: true });

		const remainingTimers = await db
			.select()
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(remainingTimers).toHaveLength(0);

		const sessions = await db
			.select()
			.from(activitySessions)
			.where(eq(activitySessions.activityId, act.id));
		expect(sessions).toHaveLength(1);
		expect(sessions[0].endAt).not.toBeNull();
	});

	test('updateRoutine preserves checklist item UUIDs across reorders and in-place renames', async () => {
		const routine = await createRoutine(userAId, {
			name: 'Morning Checklist Routine',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: ['Drink water', 'Stretch', 'Review plan']
		});

		const before = await db
			.select()
			.from(routineChecklistItems)
			.where(eq(routineChecklistItems.routineId, routine.id))
			.orderBy(asc(routineChecklistItems.sortOrder));
		expect(before).toHaveLength(3);
		const [waterBefore, stretchBefore, reviewBefore] = before;

		// Start routine timer and check off "Drink water" and "Stretch"
		await mutateRoutineTimer(userAId, routine.id, { action: 'start', mode: 'stopwatch' });
		await mutateRoutineTimer(userAId, routine.id, {
			action: 'toggle_step',
			stepId: waterBefore.id,
			checked: true
		});
		await mutateRoutineTimer(userAId, routine.id, {
			action: 'toggle_step',
			stepId: stretchBefore.id,
			checked: true
		});

		// Edit 1: keep "Drink water" at 0, rename "Stretch" -> "Stretch 5m" in-place at 1, keep "Review plan" at 2.
		const updated1 = await updateRoutine(userAId, routine.id, {
			name: 'Morning Checklist Routine (Edited)',
			estimatedMinutes: 12,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: ['Drink water', 'Stretch 5m', 'Review plan']
		});
		expect(updated1).toEqual({ ok: true });

		const after1 = await db
			.select()
			.from(routineChecklistItems)
			.where(eq(routineChecklistItems.routineId, routine.id))
			.orderBy(asc(routineChecklistItems.sortOrder));
		expect(after1).toHaveLength(3);
		expect(after1[0].id).toBe(waterBefore.id);
		expect(after1[1].id).toBe(stretchBefore.id);
		expect(after1[1].label).toBe('Stretch 5m');
		expect(after1[2].id).toBe(reviewBefore.id);

		// Active timer still recognizes both checked items
		const timers = await listActiveRoutineTimers(userAId);
		const active = timers.find((t) => t.routineId === routine.id);
		expect(active?.checkedItemIds).toContain(waterBefore.id);
		expect(active?.checkedItemIds).toContain(stretchBefore.id);

		// Edit 2: delete middle item ("Stretch 5m"), shift "Review plan" up, and append brand-new "Journal"
		const updated2 = await updateRoutine(userAId, routine.id, {
			name: 'Morning Checklist Routine (Edited)',
			estimatedMinutes: 12,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: ['Drink water', 'Review plan', 'Journal']
		});
		expect(updated2).toEqual({ ok: true });

		const after2 = await db
			.select()
			.from(routineChecklistItems)
			.where(eq(routineChecklistItems.routineId, routine.id))
			.orderBy(asc(routineChecklistItems.sortOrder));
		expect(after2).toHaveLength(3);
		expect(after2[0].id).toBe(waterBefore.id);
		expect(after2[1].id).toBe(reviewBefore.id);
		// Brand-new item must NOT inherit the deleted middle item's UUID
		expect(after2[2].id).not.toBe(stretchBefore.id);
		expect(after2[2].label).toBe('Journal');

		await mutateRoutineTimer(userAId, routine.id, { action: 'discard' });
	});

	test('stopActivitySession supports discard (deletes open segment & resets IN_PROGRESS todo) and overrideEndAt clamping', async () => {
		const act = await createActivity(userAId, { name: 'Forgotten Timer Test' });
		const todo = await createTodo(userAId, act.id, { title: 'Long task' });
		expect(todo.ok).toBe(true);
		if (!todo.ok) return;

		// 1. Start on todo, then discard -> active timer and open segment removed, todo back to OPEN
		const started1 = await startActivitySession(userAId, act.id, { todoId: todo.id });
		expect(started1.ok).toBe(true);

		const discarded = await stopActivitySession(userAId, act.id, { discard: true });
		expect(discarded.ok).toBe(true);

		const timersAfterDiscard = await db
			.select()
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(timersAfterDiscard).toHaveLength(0);

		const sessionsAfterDiscard = await db
			.select()
			.from(activitySessions)
			.where(eq(activitySessions.activityId, act.id));
		expect(sessionsAfterDiscard).toHaveLength(0);

		// 2. Start again, stop with overrideEndAt before start -> clamped safely to >= startAt
		const started2 = await startActivitySession(userAId, act.id);
		expect(started2.ok).toBe(true);

		const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
		const stopped = await stopActivitySession(userAId, act.id, { overrideEndAt: pastIso });
		expect(stopped.ok).toBe(true);

		const sessionsAfterOverride = await db
			.select()
			.from(activitySessions)
			.where(eq(activitySessions.activityId, act.id));
		expect(sessionsAfterOverride).toHaveLength(1);
		const seg = sessionsAfterOverride[0];
		expect(seg.endAt).not.toBeNull();
		expect(seg.endAt!.getTime()).toBe(seg.startAt.getTime());
	});

	test('switching Stopwatch <-> Countdown preserves original targetSeconds without resetting', async () => {
		const act = await createActivity(userAId, { name: 'Tab Switch Regression Test' });
		const started = await startActivitySession(userAId, act.id, { pomodoroMinutes: 40 });
		expect(started.ok).toBe(true);

		const [before] = await db
			.select({ mode: activeTimers.mode, targetSeconds: activeTimers.targetSeconds })
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(before.mode).toBe('countdown');
		expect(before.targetSeconds).toBe(2400);

		// Switch to stopwatch -> mode changes, targetSeconds is preserved
		expect(await updateSessionPomodoro(userAId, act.id, { clear: true })).toEqual({ ok: true });
		const [asStopwatch] = await db
			.select({ mode: activeTimers.mode, targetSeconds: activeTimers.targetSeconds })
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(asStopwatch.mode).toBe('stopwatch');
		expect(asStopwatch.targetSeconds).toBe(2400);

		// Switch back to countdown -> resumes exact same 2400s target
		expect(
			await updateSessionPomodoro(userAId, act.id, { resumeCountdown: true, durationMinutes: 25 })
		).toEqual({ ok: true });
		const [resumed] = await db
			.select({ mode: activeTimers.mode, targetSeconds: activeTimers.targetSeconds })
			.from(activeTimers)
			.where(eq(activeTimers.activityId, act.id));
		expect(resumed.mode).toBe('countdown');
		expect(resumed.targetSeconds).toBe(2400);

		await stopActivitySession(userAId, act.id, { discard: true });
	});
});
