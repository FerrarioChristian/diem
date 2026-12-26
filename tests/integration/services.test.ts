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
	authSessions,
	routineChecklistItems,
	routineCompletions,
	users
} from '#lib/server/db/schema.js';
import { hashPassword } from '#lib/server/auth/password.js';
import { createSession } from '#lib/server/auth/session.js';
import { authenticateUser, changeUserPassword } from '#lib/server/services/auth.service.js';
import { getStatisticsPageData } from '#lib/server/services/analytics.service.js';
import { updateUserSchedule } from '#lib/server/services/sleep.service.js';
import {
	createActivity,
	deleteActivity,
	getActivityDetails,
	getActivitySessionCalibrations,
	listActivitySessionsPage,
	setActivityArchived,
	toggleActivityFavorite,
	updateActivity,
	updateActivityEstimate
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
	completeRoutine,
	createRoutine,
	deleteRoutine,
	getRoutineDetails,
	getRoutinesPageData,
	listRoutineCompletionsPage,
	postponeRoutine,
	setRoutineArchived,
	updateRoutine,
	updateRoutineEstimate
} from '#lib/server/services/routine.service.js';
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
	listTodosForActivity,
	listUnplannedDueTodos,
	mutateTodoChecklist,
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

	test('updateUserSchedule updates wake/bed/sleep and optional timezone', async () => {
		await updateUserSchedule(userAId, {
			wakeTime: '07:15',
			bedTime: '23:45',
			sleepTargetMinutes: 450,
			timezone: 'America/New_York'
		});
		const [u1] = await db
			.select({
				timezone: users.timezone,
				wakeTime: users.wakeTime,
				bedTime: users.bedTime,
				sleepTargetMinutes: users.sleepTargetMinutes
			})
			.from(users)
			.where(eq(users.id, userAId));
		expect(u1).toEqual({
			timezone: 'America/New_York',
			wakeTime: '07:15',
			bedTime: '23:45',
			sleepTargetMinutes: 450
		});

		// Omitting timezone keeps the previously saved timezone
		await updateUserSchedule(userAId, {
			wakeTime: '08:00',
			bedTime: '23:30',
			sleepTargetMinutes: 480
		});
		const [u2] = await db
			.select({ timezone: users.timezone, wakeTime: users.wakeTime })
			.from(users)
			.where(eq(users.id, userAId));
		expect(u2.timezone).toBe('America/New_York');
		expect(u2.wakeTime).toBe('08:00');

		// Restore Europe/Rome for subsequent tests
		await updateUserSchedule(userAId, {
			wakeTime: '08:00',
			bedTime: '23:30',
			sleepTargetMinutes: 480,
			timezone: 'Europe/Rome'
		});
	});

	test('changeUserPassword verifies current password, rotates hash, and invalidates other sessions only', async () => {
		const initialHash = await hashPassword('test-password-123');
		await db.update(users).set({ passwordHash: initialHash }).where(eq(users.id, userBId));

		const [userRow] = await db
			.select({ username: users.username })
			.from(users)
			.where(eq(users.id, userBId));

		const currentSess = await createSession(userBId);
		const otherSess = await createSession(userBId);

		// Wrong current password rejected; both sessions untouched
		const bad = await changeUserPassword(userBId, {
			currentPassword: 'wrong-password',
			newPassword: 'new-secret-password',
			currentSessionId: currentSess.sessionId
		});
		expect(bad).toEqual({ ok: false, error: 'INVALID_CURRENT_PASSWORD' });

		// Correct current password updates hash & deletes ONLY other sessions
		const ok = await changeUserPassword(userBId, {
			currentPassword: 'test-password-123',
			newPassword: 'new-secret-password',
			currentSessionId: currentSess.sessionId
		});
		expect(ok).toEqual({ ok: true });

		expect(await authenticateUser(userRow.username, 'test-password-123')).toBeNull();
		expect(await authenticateUser(userRow.username, 'new-secret-password')).not.toBeNull();

		const remaining = await db
			.select({ id: authSessions.id })
			.from(authSessions)
			.where(eq(authSessions.userId, userBId));
		expect(remaining.map((r) => r.id)).toEqual([currentSess.sessionId]);
		expect(remaining.some((r) => r.id === otherSess.sessionId)).toBe(false);
	});

	test('stopActivitySession persists focusQuality and analytics aggregates qualitySummary & topActivities.avgQuality', async () => {
		const act = await createActivity(userAId, { name: 'Deep Quality Coding' });
		const started = await startActivitySession(userAId, act.id);
		expect(started.ok).toBe(true);
		if (!started.ok) return;

		// Backdate startAt by 30m so clipped duration > 0
		const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
		await db
			.update(activitySessions)
			.set({ startAt: thirtyMinAgo })
			.where(eq(activitySessions.id, started.sessionId));

		const stopped = await stopActivitySession(userAId, act.id, {
			notes: 'Zero distractions',
			focusQuality: 3
		});
		expect(stopped.ok).toBe(true);

		const [seg] = await db
			.select({ focusQuality: activitySessions.focusQuality, notes: activitySessions.notes })
			.from(activitySessions)
			.where(eq(activitySessions.id, started.sessionId));
		expect(seg.focusQuality).toBe(3);
		expect(seg.notes).toBe('Zero distractions');

		const stats = await getStatisticsPageData(
			{
				id: userAId,
				username: 'test_a',
				timezone: 'Europe/Rome',
				wakeTime: '08:00',
				bedTime: '23:30',
				sleepTargetMinutes: 480
			},
			'today'
		);
		expect(stats.qualitySummary.ratedSessionsCount).toBeGreaterThanOrEqual(1);
		expect(stats.qualitySummary.deepFocusPercent).toBeGreaterThan(0);
		const actStat = stats.topActivities.find((a) => a.id === act.id);
		expect(actStat?.avgQuality).toBe(3);
	});

	test('setRoutineArchived stops active timer, preserves completion history, hides from active lists, and enforces ownership', async () => {
		const routine = await createRoutine(userAId, {
			name: 'Archive History Routine',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: []
		});

		// Record one completion + start a live routine timer
		const done = await completeRoutine(userAId, 'Europe/Rome', {
			routineId: routine.id,
			actualDurationSeconds: 600
		});
		expect(done.ok).toBe(true);
		expect(
			await mutateRoutineTimer(userAId, routine.id, { action: 'start', mode: 'stopwatch' })
		).toEqual({ ok: true, startState: 'started' });
		expect((await listActiveRoutineTimers(userAId)).some((t) => t.routineId === routine.id)).toBe(
			true
		);

		// Cross-tenant archive attempt must fail
		expect(await setRoutineArchived(userBId, routine.id, true)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});

		// Archive routine as owner -> active timer deleted, hidden from active list, visible in archivedRoutines, history preserved
		expect(await setRoutineArchived(userAId, routine.id, true)).toEqual({ ok: true });
		expect((await listActiveRoutineTimers(userAId)).some((t) => t.routineId === routine.id)).toBe(
			false
		);

		const pageData = await getRoutinesPageData(userAId, 'Europe/Rome', { includeArchived: true });
		expect(pageData.routines.some((r) => r.id === routine.id)).toBe(false);
		expect(pageData.archivedRoutines.some((r) => r.id === routine.id)).toBe(true);
		expect(pageData.heatmapRawCompletions.some((c) => c.routineId === routine.id)).toBe(true);

		// Restore routine -> returns to active list
		expect(await setRoutineArchived(userAId, routine.id, false)).toEqual({ ok: true });
		const restoredData = await getRoutinesPageData(userAId, 'Europe/Rome', {
			includeArchived: true
		});
		expect(restoredData.routines.some((r) => r.id === routine.id)).toBe(true);
		expect(restoredData.archivedRoutines.some((r) => r.id === routine.id)).toBe(false);
	});

	test('B.7: updateActivityEstimate and getActivitySessionCalibrations compute historical averages cleanly', async () => {
		const act = await createActivity(userAId, {
			name: 'Calibrated Activity',
			defaultEstimatedMinutes: 30
		});

		// Insert 3 completed 60m sessions + 1 tiny 15s click (must be ignored)
		const now = Date.now();
		await db.insert(activitySessions).values([
			{
				userId: userAId,
				activityId: act.id,
				startAt: new Date(now - 5 * 3600 * 1000),
				endAt: new Date(now - 4 * 3600 * 1000)
			},
			{
				userId: userAId,
				activityId: act.id,
				startAt: new Date(now - 3 * 3600 * 1000),
				endAt: new Date(now - 2 * 3600 * 1000)
			},
			{
				userId: userAId,
				activityId: act.id,
				startAt: new Date(now - 90 * 60 * 1000),
				endAt: new Date(now - 30 * 60 * 1000)
			},
			{
				userId: userAId,
				activityId: act.id,
				startAt: new Date(now - 20 * 1000),
				endAt: new Date(now - 5 * 1000)
			}
		]);

		const cals = await getActivitySessionCalibrations(userAId);
		const cal = cals.get(act.id);
		expect(cal).toBeDefined();
		expect(cal!.sampleCount).toBe(3);
		expect(cal!.averageMinutes).toBe(60);

		const details = await getActivityDetails(userAId, act.id, 'Europe/Rome');
		expect(details?.calibration?.shouldSuggest).toBe(true);
		expect(details?.calibration?.suggestedMinutes).toBe(60);

		// Cross-tenant estimate update rejected; owner update succeeds
		expect(await updateActivityEstimate(userBId, act.id, 60)).toEqual({
			ok: false,
			error: 'NOT_FOUND'
		});
		expect(await updateActivityEstimate(userAId, act.id, 60)).toEqual({ ok: true });
		const afterDetails = await getActivityDetails(userAId, act.id, 'Europe/Rome');
		expect(afterDetails?.defaultEstimatedMinutes).toBe(60);
		expect(afterDetails?.calibration?.shouldSuggest).toBe(false);
	});

	test('B.9: first-class Todos (priority ordering, dueDate, checklist + anti-IDOR) and MONTHLY_DATE routines', async () => {
		const act = await createActivity(userAId, { name: 'First-Class Todo Activity' });

		const lowTodo = await createTodo(userAId, act.id, {
			title: 'Low Priority Task',
			priority: 'LOW'
		});
		const highTodo = await createTodo(userAId, act.id, {
			title: 'High Priority Task',
			priority: 'HIGH',
			dueDate: '2026-12-30',
			checklistItems: ['Step A', 'Step B']
		});
		expect(lowTodo.ok && highTodo.ok).toBe(true);
		if (!highTodo.ok || !lowTodo.ok) return;

		// HIGH priority sorts ahead of LOW
		const list = await listTodosForActivity(userAId, act.id);
		expect(list[0].id).toBe(highTodo.id);
		expect(list[0].priority).toBe('HIGH');
		expect(list[0].dueDate).toBe('2026-12-30');
		expect(list[0].checklistItems.map((c) => c.label)).toEqual(['Step A', 'Step B']);

		// Checklist toggle + add + remove + cross-tenant protection
		const stepAId = list[0].checklistItems[0].id;
		expect(
			await mutateTodoChecklist(userBId, highTodo.id, {
				action: 'toggle',
				itemId: stepAId,
				completed: true
			})
		).toEqual({ ok: false, error: 'NOT_FOUND' });

		expect(
			await mutateTodoChecklist(userAId, highTodo.id, {
				action: 'toggle',
				itemId: stepAId,
				completed: true
			})
		).toEqual({ ok: true });
		const added = await mutateTodoChecklist(userAId, highTodo.id, {
			action: 'add',
			label: 'Step C'
		});
		expect(added.ok).toBe(true);

		const detail = await getTodoDetails(userAId, highTodo.id);
		expect(detail?.todo.checklistItems).toHaveLength(3);
		expect(detail?.todo.checklistItems[0].completed).toBe(true);

		if (added.ok && added.item) {
			expect(
				await mutateTodoChecklist(userAId, highTodo.id, {
					action: 'remove',
					itemId: added.item.id
				})
			).toEqual({ ok: true });
		}

		// MONTHLY_DATE routine persists and loads with targetDayOfMonth
		const monthly = await createRoutine(userAId, {
			name: 'Monthly Invoice Check',
			estimatedMinutes: 15,
			recurrenceType: 'MONTHLY_DATE',
			targetDayOfMonth: 28,
			checklistItems: []
		});
		const pageData = await getRoutinesPageData(userAId, 'Europe/Rome');
		const found = pageData.routines.find((r) => r.id === monthly.id);
		expect(found?.recurrenceType).toBe('MONTHLY_DATE');
		expect(found?.targetDayOfMonth).toBe(28);
	});

	test('History pagination (activities & routines) + bounded routines window + anti-IDOR', async () => {
		const act = await createActivity(userAId, { name: 'Paginated History Activity' });
		const now = Date.now();
		// Insert 4 sessions: 3 recent + 1 older than 90 days (120 days ago)
		const oldStart = new Date(now - 120 * 24 * 60 * 60 * 1000);
		const oldEnd = new Date(oldStart.getTime() + 3600 * 1000); // 1h
		const recentStarts = [3, 2, 1].map((h) => new Date(now - h * 60 * 60 * 1000));

		await db.insert(activitySessions).values([
			{ userId: userAId, activityId: act.id, startAt: oldStart, endAt: oldEnd },
			...recentStarts.map((s) => ({
				userId: userAId,
				activityId: act.id,
				startAt: s,
				endAt: new Date(s.getTime() + 1800 * 1000) // 30m each
			}))
		]);

		// getActivityDetails allTimeTotalSeconds includes the >90d session (3600 + 3*1800 = 9000s)
		const actDetail = await getActivityDetails(userAId, act.id, 'Europe/Rome');
		expect(actDetail?.totalSessionCount).toBe(4);
		expect(actDetail?.hasMoreSessions).toBe(false);
		expect(actDetail?.stats.allTimeTotalSeconds).toBe(9000);

		// Paginated slicing works cleanly + anti-IDOR
		const page1 = await listActivitySessionsPage(userAId, act.id, { limit: 2, offset: 0 });
		expect(page1?.sessions).toHaveLength(2);
		expect(page1?.totalCount).toBe(4);
		expect(page1?.hasMore).toBe(true);

		const page2 = await listActivitySessionsPage(userAId, act.id, { limit: 2, offset: 2 });
		expect(page2?.sessions).toHaveLength(2);
		expect(page2?.hasMore).toBe(false);
		expect(page1?.sessions.map((s) => s.id)).not.toContain(page2?.sessions[0].id);

		expect(await listActivitySessionsPage(userBId, act.id, { limit: 2, offset: 0 })).toBeNull();

		// Routine completions pagination + bounded 365d heatmap window + all-time SQL KPIs
		const routine = await createRoutine(userAId, {
			name: 'Paginated History Routine',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			checklistItems: []
		});

		const twoYearsAgo = new Date(now - 500 * 24 * 60 * 60 * 1000);
		const oldDateStr = twoYearsAgo.toISOString().slice(0, 10);
		const recentDateStr = new Date(now - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

		await db.insert(routineCompletions).values([
			{
				userId: userAId,
				routineId: routine.id,
				completedAt: twoYearsAgo,
				completedDate: oldDateStr,
				actualDurationSeconds: 600,
				onTime: false
			},
			{
				userId: userAId,
				routineId: routine.id,
				completedAt: new Date(now - 3 * 60 * 60 * 1000),
				completedDate: recentDateStr,
				actualDurationSeconds: 600,
				onTime: true
			},
			{
				userId: userAId,
				routineId: routine.id,
				completedAt: new Date(now - 2 * 60 * 60 * 1000),
				completedDate: recentDateStr,
				actualDurationSeconds: 600,
				onTime: true
			}
		]);

		const routineDetail = await getRoutineDetails(userAId, routine.id, 'Europe/Rome');
		expect(routineDetail?.stats.totalCompletions).toBe(3);
		expect(routineDetail?.hasMoreCompletions).toBe(false);

		const rPage1 = await listRoutineCompletionsPage(userAId, routine.id, { limit: 2, offset: 0 });
		expect(rPage1?.completions).toHaveLength(2);
		expect(rPage1?.totalCount).toBe(3);
		expect(rPage1?.hasMore).toBe(true);

		const rPage2 = await listRoutineCompletionsPage(userAId, routine.id, { limit: 2, offset: 2 });
		expect(rPage2?.completions).toHaveLength(1);
		expect(rPage2?.hasMore).toBe(false);

		expect(
			await listRoutineCompletionsPage(userBId, routine.id, { limit: 2, offset: 0 })
		).toBeNull();

		// Heatmap raw completions on /routines exclude the 500-day-old completion
		const routinesPage = await getRoutinesPageData(userAId, 'Europe/Rome');
		expect(
			routinesPage.heatmapRawCompletions.some(
				(c) => c.routineId === routine.id && c.completedDate === oldDateStr
			)
		).toBe(false);
		expect(
			routinesPage.heatmapRawCompletions.some(
				(c) => c.routineId === routine.id && c.completedDate === recentDateStr
			)
		).toBe(true);
	});

	test('Unplanned due-soon todos exclude planned & far-future todos and stay scoped per user', async () => {
		const actA = await createActivity(userAId, { name: 'Due Soon Test Activity' });
		const dueTomorrow = await createTodo(userAId, actA.id, {
			title: 'Unplanned Urgent Todo',
			priority: 'HIGH',
			dueDate: '2026-12-27',
			checklistItems: ['First check']
		});
		const dueFarFuture = await createTodo(userAId, actA.id, {
			title: 'Far Future Todo',
			dueDate: '2027-06-01'
		});
		const alreadyPlanned = await createTodo(userAId, actA.id, {
			title: 'Already Planned Urgent Todo',
			dueDate: '2026-12-26',
			plannedDate: '2026-12-26'
		});
		expect(dueTomorrow.ok && dueFarFuture.ok && alreadyPlanned.ok).toBe(true);
		if (!dueTomorrow.ok || !dueFarFuture.ok || !alreadyPlanned.ok) return;

		const dueForA = await listUnplannedDueTodos(userAId, '2026-12-27');
		expect(dueForA.map((t) => t.id)).toContain(dueTomorrow.id);
		expect(dueForA.map((t) => t.id)).not.toContain(dueFarFuture.id);
		expect(dueForA.map((t) => t.id)).not.toContain(alreadyPlanned.id);
		expect(dueForA.find((t) => t.id === dueTomorrow.id)?.checklistItems).toHaveLength(1);

		const dueForB = await listUnplannedDueTodos(userBId, '2026-12-27');
		expect(dueForB.map((t) => t.id)).not.toContain(dueTomorrow.id);
	});
});
