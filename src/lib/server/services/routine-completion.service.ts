import { and, desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activeTimers,
	activitySessions,
	routineCompletions,
	routines
} from '#lib/server/db/schema.js';
import { evaluateRoutine } from '#lib/domain/recurrence.js';
import { toLocalDateString } from '#lib/utils/date.js';
import { computeElapsedFromTimer } from './routine-timer.service.js';

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function completeRoutineInTx(
	tx: DbTransaction,
	userId: string,
	now: Date,
	todayStr: string,
	input: {
		routineId: string;
		actualDurationSeconds?: number | null;
		notes?: string | null;
	}
): Promise<{ ok: true; completionId: string } | { ok: false; error: 'NOT_FOUND' }> {
	const [routine] = await tx
		.select()
		.from(routines)
		.where(and(eq(routines.id, input.routineId), eq(routines.userId, userId)))
		.for('update')
		.limit(1);

	if (!routine) return { ok: false, error: 'NOT_FOUND' };

	const [activeTimer] = await tx
		.select({
			id: activeTimers.id,
			accumulatedSeconds: activeTimers.accumulatedSeconds,
			segmentStartedAt: activeTimers.segmentStartedAt
		})
		.from(activeTimers)
		.where(
			and(
				eq(activeTimers.targetType, 'ROUTINE'),
				eq(activeTimers.routineId, routine.id),
				eq(activeTimers.userId, userId)
			)
		)
		.for('update')
		.limit(1);

	const evaluation = evaluateRoutine(routine, todayStr);
	const onTime = evaluation.onTimeIfCompletedToday;
	const timerElapsed = activeTimer ? computeElapsedFromTimer(activeTimer, now.getTime()) : 0;
	const rawDurSec =
		input.actualDurationSeconds && input.actualDurationSeconds > 0
			? Math.round(input.actualDurationSeconds)
			: timerElapsed > 0
				? timerElapsed
				: null;
	const durSec = rawDurSec;

	if (activeTimer) {
		await tx
			.delete(activeTimers)
			.where(and(eq(activeTimers.id, activeTimer.id), eq(activeTimers.userId, userId)));
	}

	let linkedActivitySessionId: string | null = null;
	if (routine.activityId && durSec && durSec > 0) {
		const startAt = new Date(now.getTime() - durSec * 1000);
		const [sess] = await tx
			.insert(activitySessions)
			.values({
				userId,
				activityId: routine.activityId,
				startAt,
				endAt: now,
				notes: `Routine: ${routine.name}`
			})
			.returning({ id: activitySessions.id });
		linkedActivitySessionId = sess.id;
	}

	await tx
		.update(routines)
		.set({
			lastCompletedAt: now,
			lastCompletedDate: todayStr,
			postponedUntil: null,
			skippedUntil: null,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routine.id), eq(routines.userId, userId)));

	const [completion] = await tx
		.insert(routineCompletions)
		.values({
			userId,
			routineId: routine.id,
			completedAt: now,
			completedDate: todayStr,
			actualDurationSeconds: durSec,
			onTime,
			notes: input.notes?.trim() || null,
			linkedActivitySessionId
		})
		.returning({ id: routineCompletions.id });

	return { ok: true, completionId: completion.id };
}

/**
 * Completes a routine, logs a RoutineCompletion, updates lastCompletedAt/Date,
 * clears postpone/skip/pull flags, and creates a linked ActivitySession if configured.
 */
export async function completeRoutine(
	userId: string,
	timeZone: string,
	input: {
		routineId: string;
		actualDurationSeconds?: number | null;
		notes?: string | null;
		activeDateStr?: string;
	}
): Promise<{ ok: true; completionId: string } | { ok: false; error: 'NOT_FOUND' }> {
	const now = new Date();
	const todayStr = input.activeDateStr ?? toLocalDateString(now, timeZone);

	return db.transaction((tx) => completeRoutineInTx(tx, userId, now, todayStr, input));
}

/**
 * Atomically undoes the latest completion of a routine, removes any auto-logged ActivitySession,
 * and restores `lastCompletedAt` / `lastCompletedDate` to the previous completion.
 */
export async function undoLastRoutineCompletion(
	userId: string,
	routineId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'NO_COMPLETIONS' }> {
	return db.transaction(async (tx) => {
		const [routine] = await tx
			.select({ id: routines.id })
			.from(routines)
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
			.for('update')
			.limit(1);

		if (!routine) return { ok: false, error: 'NOT_FOUND' };

		const recent = await tx
			.select()
			.from(routineCompletions)
			.where(
				and(eq(routineCompletions.routineId, routineId), eq(routineCompletions.userId, userId))
			)
			.orderBy(desc(routineCompletions.completedAt))
			.for('update')
			.limit(2);

		const latest = recent[0];
		if (!latest) return { ok: false, error: 'NO_COMPLETIONS' };

		await tx
			.delete(routineCompletions)
			.where(and(eq(routineCompletions.id, latest.id), eq(routineCompletions.userId, userId)));

		if (latest.linkedActivitySessionId) {
			await tx
				.delete(activitySessions)
				.where(
					and(
						eq(activitySessions.id, latest.linkedActivitySessionId),
						eq(activitySessions.userId, userId)
					)
				);
		}

		const previous = recent[1] ?? null;
		await tx
			.update(routines)
			.set({
				lastCompletedAt: previous ? previous.completedAt : null,
				lastCompletedDate: previous ? previous.completedDate : null
			})
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)));

		return { ok: true };
	});
}

export async function completeBatchRoutineSession(
	userId: string,
	timeZone: string,
	items: Array<{ routineId: string; actualDurationSeconds: number; notes?: string | null }>,
	activeDateStr?: string
): Promise<{ completedCount: number }> {
	const now = new Date();
	const todayStr = activeDateStr ?? toLocalDateString(now, timeZone);

	return db.transaction(async (tx) => {
		let completedCount = 0;
		for (const item of items) {
			const res = await completeRoutineInTx(tx, userId, now, todayStr, {
				routineId: item.routineId,
				actualDurationSeconds: item.actualDurationSeconds,
				notes: item.notes ?? 'Completed via Session Runner'
			});
			if (res.ok) completedCount++;
		}
		return { completedCount };
	});
}
