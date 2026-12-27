import { and, asc, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { clampOverrideEndAt, computeElapsedSeconds } from '#lib/domain/timer.js';
import { db } from '#lib/server/db/index.js';
import {
	activeTimers,
	activities,
	activitySessions,
	activityTodos,
	categories,
	dailyPlanItems,
	type FocusLevel,
	type TimerMode
} from '#lib/server/db/schema.js';

export interface ActiveSessionOpenTodo {
	id: string;
	title: string;
	plannedDate: string | null;
	estimatedMinutes: number | null;
}

export interface ActiveSessionView {
	id: string;
	activeSessionId: string | null;
	activityId: string | null;
	planItemId: string | null;
	activityName: string;
	categoryName: string | null;
	categoryColor: string;
	focusLevel: FocusLevel;
	todoId: string | null;
	todoTitle: string | null;
	openTodos: ActiveSessionOpenTodo[];
	mode: TimerMode;
	targetSeconds: number | null;
	accumulatedSeconds: number;
	segmentStartedAt: string | null;
	startAt: string;
	pomodoroDurationMinutes: number | null;
	pomodoroEndAt: string | null;
}

const planCategories = alias(categories, 'plan_categories');

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function stopConflictingTimers(
	tx: Tx,
	userId: string,
	targetIds: string[],
	now: Date
): Promise<void> {
	if (targetIds.length === 0) return;

	const conflictingTimers = await tx
		.select({
			id: activeTimers.id,
			activeSessionId: activeTimers.activeSessionId,
			todoId: activeTimers.todoId
		})
		.from(activeTimers)
		.where(
			and(
				eq(activeTimers.userId, userId),
				inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM']),
				or(
					inArray(activeTimers.activityId, targetIds),
					inArray(activeTimers.planItemId, targetIds),
					inArray(activeTimers.id, targetIds)
				)
			)
		);

	const sessionIdsToClose = conflictingTimers
		.map((t) => t.activeSessionId)
		.filter((id): id is string => id !== null);

	if (sessionIdsToClose.length > 0) {
		const openSegs = await tx
			.select({ id: activitySessions.id, startAt: activitySessions.startAt })
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, userId),
					inArray(activitySessions.id, sessionIdsToClose),
					isNull(activitySessions.endAt)
				)
			);
		for (const seg of openSegs) {
			const endAt = now.getTime() < seg.startAt.getTime() ? seg.startAt : now;
			await tx
				.update(activitySessions)
				.set({ endAt })
				.where(and(eq(activitySessions.id, seg.id), eq(activitySessions.userId, userId)));
		}
	}

	const todoIdsToReset = conflictingTimers
		.map((t) => t.todoId)
		.filter((id): id is string => id !== null);
	if (todoIdsToReset.length > 0) {
		await tx
			.update(activityTodos)
			.set({ status: 'OPEN' })
			.where(
				and(
					eq(activityTodos.userId, userId),
					inArray(activityTodos.id, todoIdsToReset),
					eq(activityTodos.status, 'IN_PROGRESS')
				)
			);
	}

	if (conflictingTimers.length > 0) {
		await tx.delete(activeTimers).where(
			and(
				eq(activeTimers.userId, userId),
				inArray(
					activeTimers.id,
					conflictingTimers.map((t) => t.id)
				)
			)
		);
	}
}

async function closeOrphanedOpenSessions(
	tx: Tx,
	userId: string,
	target: { activityId?: string | null; planItemId?: string | null },
	now: Date
): Promise<void> {
	const matchers = [];
	if (target.activityId) matchers.push(eq(activitySessions.activityId, target.activityId));
	if (target.planItemId) matchers.push(eq(activitySessions.planItemId, target.planItemId));
	if (matchers.length === 0) return;

	const openRows = await tx
		.select({ id: activitySessions.id, startAt: activitySessions.startAt })
		.from(activitySessions)
		.where(
			and(
				eq(activitySessions.userId, userId),
				isNull(activitySessions.endAt),
				matchers.length === 1 ? matchers[0] : or(...matchers)
			)
		);

	for (const seg of openRows) {
		const endAt = now.getTime() < seg.startAt.getTime() ? seg.startAt : now;
		await tx
			.update(activitySessions)
			.set({ endAt })
			.where(and(eq(activitySessions.id, seg.id), eq(activitySessions.userId, userId)));
	}
}

export async function listActiveSessions(userId: string): Promise<ActiveSessionView[]> {
	const rows = await db
		.select({
			id: activeTimers.id,
			activeSessionId: activeTimers.activeSessionId,
			activityId: activeTimers.activityId,
			planItemId: activeTimers.planItemId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryName: categories.name,
			categoryColor: categories.color,
			planTitle: dailyPlanItems.title,
			planType: dailyPlanItems.itemType,
			planCategoryName: planCategories.name,
			planCategoryColor: planCategories.color,
			todoId: activeTimers.todoId,
			todoTitle: activityTodos.title,
			todoFocusOverride: activityTodos.focusLevelOverride,
			mode: activeTimers.mode,
			targetSeconds: activeTimers.targetSeconds,
			accumulatedSeconds: activeTimers.accumulatedSeconds,
			segmentStartedAt: activeTimers.segmentStartedAt,
			createdAt: activeTimers.createdAt
		})
		.from(activeTimers)
		.leftJoin(activities, eq(activeTimers.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.leftJoin(dailyPlanItems, eq(activeTimers.planItemId, dailyPlanItems.id))
		.leftJoin(planCategories, eq(dailyPlanItems.categoryId, planCategories.id))
		.leftJoin(activityTodos, eq(activeTimers.todoId, activityTodos.id))
		.where(
			and(
				eq(activeTimers.userId, userId),
				inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM'])
			)
		)
		.orderBy(desc(activeTimers.createdAt));

	const activityIds = [
		...new Set(rows.map((r) => r.activityId).filter((id): id is string => id !== null))
	];
	const openTodosByActivity = new Map<string, ActiveSessionOpenTodo[]>();

	if (activityIds.length > 0) {
		const openTodoRows = await db
			.select({
				id: activityTodos.id,
				activityId: activityTodos.activityId,
				title: activityTodos.title,
				plannedDate: activityTodos.plannedDate,
				estimatedMinutes: activityTodos.estimatedMinutes
			})
			.from(activityTodos)
			.where(
				and(
					eq(activityTodos.userId, userId),
					inArray(activityTodos.activityId, activityIds),
					ne(activityTodos.status, 'DONE')
				)
			)
			.orderBy(asc(activityTodos.sortOrder), asc(activityTodos.createdAt));

		for (const t of openTodoRows) {
			const list = openTodosByActivity.get(t.activityId) ?? [];
			list.push({
				id: t.id,
				title: t.title,
				plannedDate: t.plannedDate,
				estimatedMinutes: t.estimatedMinutes
			});
			openTodosByActivity.set(t.activityId, list);
		}
	}

	return rows.map((r) => {
		const rawTodos = r.activityId ? (openTodosByActivity.get(r.activityId) ?? []) : [];
		const openTodos = r.todoId
			? [...rawTodos.filter((t) => t.id === r.todoId), ...rawTodos.filter((t) => t.id !== r.todoId)]
			: rawTodos;

		const isCountdown = r.mode === 'countdown' && r.targetSeconds !== null && r.targetSeconds > 0;
		const pomodoroDurationMinutes = isCountdown
			? Math.max(1, Math.round(r.targetSeconds! / 60))
			: null;
		const pomodoroEndAt =
			isCountdown && r.segmentStartedAt
				? new Date(
						r.segmentStartedAt.getTime() +
							Math.max(0, r.targetSeconds! - r.accumulatedSeconds) * 1000
					).toISOString()
				: null;

		return {
			id: r.id,
			activeSessionId: r.activeSessionId,
			activityId: r.activityId,
			planItemId: r.planItemId,
			activityName: r.activityName ?? r.planTitle ?? 'Event',
			categoryName: r.categoryName ?? r.planCategoryName ?? null,
			categoryColor: r.categoryColor ?? r.planCategoryColor ?? 'slate',
			focusLevel:
				r.todoFocusOverride ??
				r.activityFocus ??
				(r.planType === 'WORK_TARGET' ? 'HIGH' : 'MEDIUM'),
			todoId: r.todoId,
			todoTitle: r.todoTitle ?? null,
			openTodos,
			mode: r.mode,
			targetSeconds: r.targetSeconds,
			accumulatedSeconds: r.accumulatedSeconds,
			segmentStartedAt: r.segmentStartedAt ? r.segmentStartedAt.toISOString() : null,
			startAt: (r.segmentStartedAt ?? r.createdAt).toISOString(),
			pomodoroDurationMinutes,
			pomodoroEndAt
		};
	});
}

export async function startActivitySession(
	userId: string,
	activityId: string,
	opts?: {
		todoId?: string | null;
		newTodoTitle?: string | null;
		stopActivityIds?: string[];
		pomodoroMinutes?: number | null;
	}
): Promise<
	| { ok: true; sessionId: string; todoId: string | null }
	| { ok: false; error: 'NOT_FOUND' | 'ALREADY_ACTIVE' }
> {
	return db.transaction(async (tx) => {
		const [activity] = await tx
			.select({ id: activities.id })
			.from(activities)
			.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
			.limit(1);

		if (!activity) return { ok: false, error: 'NOT_FOUND' };

		// Stop any conflicting sessions requested by user in soft-conflict resolution
		const toStop = (opts?.stopActivityIds ?? []).filter((id) => id !== activityId);
		const now = new Date();
		await stopConflictingTimers(tx, userId, toStop, now);

		const [existing] = await tx
			.select({ id: activeTimers.id })
			.from(activeTimers)
			.where(and(eq(activeTimers.userId, userId), eq(activeTimers.activityId, activityId)))
			.limit(1);

		if (existing) return { ok: false, error: 'ALREADY_ACTIVE' };

		await closeOrphanedOpenSessions(tx, userId, { activityId }, now);

		let resolvedTodoId: string | null = null;
		if (opts?.newTodoTitle && opts.newTodoTitle.trim().length > 0) {
			const [createdTodo] = await tx
				.insert(activityTodos)
				.values({
					userId,
					activityId,
					title: opts.newTodoTitle.trim(),
					status: 'IN_PROGRESS'
				})
				.returning({ id: activityTodos.id });
			resolvedTodoId = createdTodo.id;
		} else if (opts?.todoId) {
			const [ownedTodo] = await tx
				.select({ id: activityTodos.id })
				.from(activityTodos)
				.where(
					and(
						eq(activityTodos.id, opts.todoId),
						eq(activityTodos.activityId, activityId),
						eq(activityTodos.userId, userId)
					)
				)
				.limit(1);
			if (ownedTodo) {
				resolvedTodoId = ownedTodo.id;
				await tx
					.update(activityTodos)
					.set({ status: 'IN_PROGRESS' })
					.where(
						and(
							eq(activityTodos.id, ownedTodo.id),
							eq(activityTodos.userId, userId),
							eq(activityTodos.status, 'OPEN')
						)
					);
			}
		}

		const startedAt = new Date();
		const pomoMins =
			opts?.pomodoroMinutes && opts.pomodoroMinutes > 0 ? Math.round(opts.pomodoroMinutes) : null;
		const [created] = await tx
			.insert(activitySessions)
			.values({
				userId,
				activityId,
				todoId: resolvedTodoId,
				startAt: startedAt,
				endAt: null
			})
			.returning({ id: activitySessions.id });

		await tx.insert(activeTimers).values({
			userId,
			targetType: 'ACTIVITY',
			activityId,
			todoId: resolvedTodoId,
			mode: pomoMins ? 'countdown' : 'stopwatch',
			targetSeconds: pomoMins ? pomoMins * 60 : null,
			accumulatedSeconds: 0,
			segmentStartedAt: startedAt,
			activeSessionId: created.id,
			updatedAt: startedAt
		});

		return { ok: true, sessionId: created.id, todoId: resolvedTodoId };
	});
}

export async function startTodoSession(
	userId: string,
	todoId: string,
	opts?: {
		stopActivityIds?: string[];
		pomodoroMinutes?: number | null;
	}
): Promise<
	| { ok: true; sessionId: string; activityId: string; todoId: string }
	| { ok: false; error: 'NOT_FOUND' | 'ALREADY_ACTIVE' }
> {
	const [todo] = await db
		.select({ id: activityTodos.id, activityId: activityTodos.activityId })
		.from(activityTodos)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.limit(1);

	if (!todo) return { ok: false, error: 'NOT_FOUND' };

	const res = await startActivitySession(userId, todo.activityId, {
		todoId: todo.id,
		stopActivityIds: opts?.stopActivityIds,
		pomodoroMinutes: opts?.pomodoroMinutes
	});
	if (!res.ok) return res;
	return { ok: true, sessionId: res.sessionId, activityId: todo.activityId, todoId: todo.id };
}

export async function startPlanItemSession(
	userId: string,
	planItemId: string,
	opts?: {
		stopActivityIds?: string[];
		pomodoroMinutes?: number | null;
	}
): Promise<
	| { ok: true; sessionId: string; todoId: null }
	| { ok: false; error: 'NOT_FOUND' | 'ALREADY_ACTIVE' }
> {
	return db.transaction(async (tx) => {
		const [planItem] = await tx
			.select({ id: dailyPlanItems.id, activityId: dailyPlanItems.activityId })
			.from(dailyPlanItems)
			.where(and(eq(dailyPlanItems.id, planItemId), eq(dailyPlanItems.userId, userId)))
			.limit(1);

		if (!planItem) return { ok: false, error: 'NOT_FOUND' };

		const toStop = (opts?.stopActivityIds ?? []).filter(
			(id) => id !== planItemId && id !== planItem.activityId
		);
		const now = new Date();
		await stopConflictingTimers(tx, userId, toStop, now);

		const existingConditions = planItem.activityId
			? or(
					eq(activeTimers.planItemId, planItemId),
					eq(activeTimers.activityId, planItem.activityId)
				)
			: eq(activeTimers.planItemId, planItemId);

		const [existing] = await tx
			.select({ id: activeTimers.id })
			.from(activeTimers)
			.where(and(eq(activeTimers.userId, userId), existingConditions))
			.limit(1);

		if (existing) return { ok: false, error: 'ALREADY_ACTIVE' };

		await closeOrphanedOpenSessions(
			tx,
			userId,
			{ activityId: planItem.activityId, planItemId },
			now
		);

		const pomoMins =
			opts?.pomodoroMinutes && opts.pomodoroMinutes > 0 ? Math.round(opts.pomodoroMinutes) : null;

		const [created] = await tx
			.insert(activitySessions)
			.values({
				userId,
				activityId: planItem.activityId ?? null,
				planItemId,
				todoId: null,
				startAt: now,
				endAt: null
			})
			.returning({ id: activitySessions.id });

		await tx.insert(activeTimers).values({
			userId,
			targetType: 'PLAN_ITEM',
			activityId: planItem.activityId ?? null,
			planItemId,
			todoId: null,
			mode: pomoMins ? 'countdown' : 'stopwatch',
			targetSeconds: pomoMins ? pomoMins * 60 : null,
			accumulatedSeconds: 0,
			segmentStartedAt: now,
			activeSessionId: created.id,
			updatedAt: now
		});

		return { ok: true, sessionId: created.id, todoId: null };
	});
}

/** Pauses an active Activity / Todo / Plan-Item timer by closing its current session segment. */
export async function pauseSessionTimer(
	userId: string,
	targetId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_ACTIVE' }> {
	return db.transaction(async (tx) => {
		const [timer] = await tx
			.select()
			.from(activeTimers)
			.where(
				and(
					eq(activeTimers.userId, userId),
					inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM']),
					or(
						eq(activeTimers.id, targetId),
						eq(activeTimers.activityId, targetId),
						eq(activeTimers.planItemId, targetId),
						eq(activeTimers.todoId, targetId),
						eq(activeTimers.activeSessionId, targetId)
					)
				)
			)
			.for('update')
			.limit(1);

		if (!timer) return { ok: false, error: 'NOT_ACTIVE' };
		if (!timer.segmentStartedAt) return { ok: true };

		const now = new Date();
		const totalElapsed = computeElapsedSeconds(
			timer.accumulatedSeconds,
			timer.segmentStartedAt.getTime(),
			now.getTime()
		);

		if (timer.activeSessionId) {
			const [seg] = await tx
				.select({ id: activitySessions.id, startAt: activitySessions.startAt })
				.from(activitySessions)
				.where(
					and(
						eq(activitySessions.id, timer.activeSessionId),
						eq(activitySessions.userId, userId),
						isNull(activitySessions.endAt)
					)
				)
				.limit(1);
			if (seg) {
				const endAt = now.getTime() < seg.startAt.getTime() ? seg.startAt : now;
				await tx
					.update(activitySessions)
					.set({ endAt })
					.where(and(eq(activitySessions.id, seg.id), eq(activitySessions.userId, userId)));
			}
		}

		await tx
			.update(activeTimers)
			.set({
				accumulatedSeconds: totalElapsed,
				segmentStartedAt: null,
				activeSessionId: null,
				updatedAt: now
			})
			.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));

		return { ok: true };
	});
}

/** Resumes a paused Activity / Todo / Plan-Item timer by opening a new session segment. */
export async function resumeSessionTimer(
	userId: string,
	targetId: string
): Promise<{ ok: true; sessionId: string | null } | { ok: false; error: 'NOT_ACTIVE' }> {
	return db.transaction(async (tx) => {
		const [timer] = await tx
			.select()
			.from(activeTimers)
			.where(
				and(
					eq(activeTimers.userId, userId),
					inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM']),
					or(
						eq(activeTimers.id, targetId),
						eq(activeTimers.activityId, targetId),
						eq(activeTimers.planItemId, targetId),
						eq(activeTimers.todoId, targetId),
						eq(activeTimers.activeSessionId, targetId)
					)
				)
			)
			.for('update')
			.limit(1);

		if (!timer) return { ok: false, error: 'NOT_ACTIVE' };
		if (timer.segmentStartedAt) return { ok: true, sessionId: timer.activeSessionId };

		const now = new Date();
		const [created] = await tx
			.insert(activitySessions)
			.values({
				userId,
				activityId: timer.activityId,
				planItemId: timer.planItemId,
				todoId: timer.todoId,
				startAt: now,
				endAt: null
			})
			.returning({ id: activitySessions.id });

		const restartCountdown =
			timer.mode === 'countdown' &&
			timer.targetSeconds !== null &&
			timer.accumulatedSeconds >= timer.targetSeconds;

		await tx
			.update(activeTimers)
			.set({
				accumulatedSeconds: restartCountdown ? 0 : timer.accumulatedSeconds,
				segmentStartedAt: now,
				activeSessionId: created.id,
				updatedAt: now
			})
			.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));

		return { ok: true, sessionId: created.id };
	});
}

/** Updates, extends, resumes, or switches mode on a live (running or paused) session timer. */
export async function updateSessionPomodoro(
	userId: string,
	targetId: string,
	input: {
		durationMinutes?: number;
		extendMinutes?: number;
		clear?: boolean;
		resumeCountdown?: boolean;
		resetFromNow?: boolean;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_ACTIVE' }> {
	return db.transaction(async (tx) => {
		const [timer] = await tx
			.select()
			.from(activeTimers)
			.where(
				and(
					eq(activeTimers.userId, userId),
					inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM']),
					or(
						eq(activeTimers.id, targetId),
						eq(activeTimers.activityId, targetId),
						eq(activeTimers.planItemId, targetId),
						eq(activeTimers.activeSessionId, targetId)
					)
				)
			)
			.for('update')
			.limit(1);

		if (!timer) return { ok: false, error: 'NOT_ACTIVE' };

		const now = new Date();
		const currentElapsed = computeElapsedSeconds(
			timer.accumulatedSeconds,
			timer.segmentStartedAt ? timer.segmentStartedAt.getTime() : null,
			now.getTime()
		);

		if (input.clear) {
			// Preserve targetSeconds so switching back to countdown resumes without resetting
			await tx
				.update(activeTimers)
				.set({ mode: 'stopwatch', updatedAt: now })
				.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));
			return { ok: true };
		}

		if (input.resumeCountdown) {
			const fallbackTarget = Math.max(
				currentElapsed + 60,
				Math.max(1, Math.round(input.durationMinutes ?? 25)) * 60
			);
			const nextTarget =
				timer.targetSeconds !== null && timer.targetSeconds > 0
					? timer.targetSeconds
					: fallbackTarget;
			await tx
				.update(activeTimers)
				.set({ mode: 'countdown', targetSeconds: nextTarget, updatedAt: now })
				.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));
			return { ok: true };
		}

		if (input.extendMinutes && input.extendMinutes > 0) {
			const extraSec = Math.round(input.extendMinutes) * 60;
			const baseTarget =
				timer.mode === 'countdown' && timer.targetSeconds !== null
					? Math.max(currentElapsed, timer.targetSeconds)
					: currentElapsed;
			await tx
				.update(activeTimers)
				.set({
					mode: 'countdown',
					targetSeconds: baseTarget + extraSec,
					updatedAt: now
				})
				.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));
			return { ok: true };
		}

		const mins = Math.max(1, Math.round(input.durationMinutes ?? 25));
		const nextTarget = input.resetFromNow
			? currentElapsed + mins * 60
			: Math.max(currentElapsed + 60, mins * 60);
		await tx
			.update(activeTimers)
			.set({
				mode: 'countdown',
				targetSeconds: nextTarget,
				updatedAt: now
			})
			.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));

		return { ok: true };
	});
}

export async function stopActivitySession(
	userId: string,
	targetId: string,
	opts?: {
		notes?: string | null;
		focusQuality?: number | null;
		markTodoDone?: boolean;
		completedTodoIds?: string[];
		markPlanItemDone?: boolean;
		nextTodoTitle?: string | null;
		nextTodoPlannedDate?: string | null;
		nextTodoEstimatedMinutes?: number | null;
		discard?: boolean;
		overrideEndAt?: string | null;
	}
): Promise<{ ok: true; sessionId: string } | { ok: false; error: 'NOT_ACTIVE' }> {
	return db.transaction(async (tx) => {
		const [timer] = await tx
			.select()
			.from(activeTimers)
			.where(
				and(
					eq(activeTimers.userId, userId),
					inArray(activeTimers.targetType, ['ACTIVITY', 'PLAN_ITEM']),
					or(
						eq(activeTimers.id, targetId),
						eq(activeTimers.activityId, targetId),
						eq(activeTimers.planItemId, targetId),
						eq(activeTimers.todoId, targetId),
						eq(activeTimers.activeSessionId, targetId)
					)
				)
			)
			.for('update')
			.limit(1);

		if (!timer) return { ok: false, error: 'NOT_ACTIVE' };

		const now = new Date();
		let closedSessionId = timer.activeSessionId ?? timer.id;

		if (opts?.discard) {
			if (timer.activeSessionId) {
				await tx
					.delete(activitySessions)
					.where(
						and(
							eq(activitySessions.id, timer.activeSessionId),
							eq(activitySessions.userId, userId),
							isNull(activitySessions.endAt)
						)
					);
			}
			await tx
				.delete(activeTimers)
				.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));

			if (timer.todoId) {
				await tx
					.update(activityTodos)
					.set({ status: 'OPEN' })
					.where(
						and(
							eq(activityTodos.id, timer.todoId),
							eq(activityTodos.userId, userId),
							eq(activityTodos.status, 'IN_PROGRESS')
						)
					);
			}

			return { ok: true, sessionId: closedSessionId };
		}

		const normalizedQuality =
			opts?.focusQuality === 1 || opts?.focusQuality === 2 || opts?.focusQuality === 3
				? opts.focusQuality
				: opts?.focusQuality === null
					? null
					: undefined;

		if (timer.activeSessionId) {
			const [seg] = await tx
				.select({ id: activitySessions.id, startAt: activitySessions.startAt })
				.from(activitySessions)
				.where(
					and(
						eq(activitySessions.id, timer.activeSessionId),
						eq(activitySessions.userId, userId),
						isNull(activitySessions.endAt)
					)
				)
				.limit(1);

			if (seg) {
				const parsedOverride = opts?.overrideEndAt ? new Date(opts.overrideEndAt) : null;
				const endAt =
					parsedOverride && Number.isFinite(parsedOverride.getTime())
						? clampOverrideEndAt(seg.startAt.getTime(), parsedOverride.getTime(), now.getTime())
						: now.getTime() < seg.startAt.getTime()
							? seg.startAt
							: now;
				await tx
					.update(activitySessions)
					.set({
						endAt,
						...(opts?.notes !== undefined ? { notes: opts.notes?.trim() || null } : {}),
						...(normalizedQuality !== undefined ? { focusQuality: normalizedQuality } : {})
					})
					.where(and(eq(activitySessions.id, seg.id), eq(activitySessions.userId, userId)));
				closedSessionId = seg.id;
			}
		} else if ((opts?.notes && opts.notes.trim().length > 0) || normalizedQuality !== undefined) {
			const cond = timer.planItemId
				? eq(activitySessions.planItemId, timer.planItemId)
				: timer.activityId
					? eq(activitySessions.activityId, timer.activityId)
					: null;
			if (cond) {
				const [latestSeg] = await tx
					.select({ id: activitySessions.id })
					.from(activitySessions)
					.where(and(eq(activitySessions.userId, userId), cond))
					.orderBy(desc(activitySessions.startAt))
					.limit(1);
				if (latestSeg) {
					await tx
						.update(activitySessions)
						.set({
							...(opts?.notes && opts.notes.trim().length > 0 ? { notes: opts.notes.trim() } : {}),
							...(normalizedQuality !== undefined ? { focusQuality: normalizedQuality } : {})
						})
						.where(and(eq(activitySessions.id, latestSeg.id), eq(activitySessions.userId, userId)));
					closedSessionId = latestSeg.id;
				}
			}
		}

		await tx
			.delete(activeTimers)
			.where(and(eq(activeTimers.id, timer.id), eq(activeTimers.userId, userId)));

		const todoIdsToComplete = new Set<string>(opts?.completedTodoIds ?? []);
		if (timer.todoId && opts?.markTodoDone) {
			todoIdsToComplete.add(timer.todoId);
		}

		if (timer.activityId && todoIdsToComplete.size > 0) {
			await tx
				.update(activityTodos)
				.set({ status: 'DONE', completedAt: now })
				.where(
					and(
						eq(activityTodos.userId, userId),
						eq(activityTodos.activityId, timer.activityId),
						inArray(activityTodos.id, [...todoIdsToComplete])
					)
				);
		}

		if (timer.todoId && !todoIdsToComplete.has(timer.todoId)) {
			await tx
				.update(activityTodos)
				.set({ status: 'OPEN' })
				.where(
					and(
						eq(activityTodos.id, timer.todoId),
						eq(activityTodos.userId, userId),
						eq(activityTodos.status, 'IN_PROGRESS')
					)
				);
		}

		if (timer.planItemId && opts?.markPlanItemDone) {
			await tx
				.update(dailyPlanItems)
				.set({ completed: true })
				.where(and(eq(dailyPlanItems.id, timer.planItemId), eq(dailyPlanItems.userId, userId)));
		}

		if (timer.activityId && opts?.nextTodoTitle && opts.nextTodoTitle.trim().length > 0) {
			await tx.insert(activityTodos).values({
				userId,
				activityId: timer.activityId,
				title: opts.nextTodoTitle.trim(),
				plannedDate: opts.nextTodoPlannedDate?.trim() || null,
				estimatedMinutes: opts.nextTodoEstimatedMinutes ?? null,
				status: 'OPEN'
			});
		}

		return { ok: true, sessionId: closedSessionId };
	});
}

export async function addManualSession(
	userId: string,
	input: {
		activityId: string;
		startAt: Date;
		endAt: Date;
		todoId?: string | null;
		notes?: string | null;
	}
): Promise<{ ok: true; sessionId: string } | { ok: false; error: 'NOT_FOUND' | 'INVALID_RANGE' }> {
	if (input.endAt.getTime() < input.startAt.getTime()) {
		return { ok: false, error: 'INVALID_RANGE' };
	}

	const [activity] = await db
		.select({ id: activities.id })
		.from(activities)
		.where(and(eq(activities.id, input.activityId), eq(activities.userId, userId)))
		.limit(1);

	if (!activity) return { ok: false, error: 'NOT_FOUND' };

	let safeTodoId: string | null = null;
	if (input.todoId) {
		const [ownedTodo] = await db
			.select({ id: activityTodos.id })
			.from(activityTodos)
			.where(
				and(
					eq(activityTodos.id, input.todoId),
					eq(activityTodos.activityId, input.activityId),
					eq(activityTodos.userId, userId)
				)
			)
			.limit(1);
		safeTodoId = ownedTodo ? ownedTodo.id : null;
	}

	const [created] = await db
		.insert(activitySessions)
		.values({
			userId,
			activityId: input.activityId,
			todoId: safeTodoId,
			startAt: input.startAt,
			endAt: input.endAt,
			notes: input.notes?.trim() || null
		})
		.returning({ id: activitySessions.id });

	return { ok: true, sessionId: created.id };
}

export async function updateSession(
	userId: string,
	sessionId: string,
	input: {
		startAt: Date;
		endAt: Date;
		todoId?: string | null;
		notes?: string | null;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'INVALID_RANGE' }> {
	if (input.endAt.getTime() < input.startAt.getTime()) {
		return { ok: false, error: 'INVALID_RANGE' };
	}

	const [existing] = await db
		.select({ id: activitySessions.id, activityId: activitySessions.activityId })
		.from(activitySessions)
		.where(and(eq(activitySessions.id, sessionId), eq(activitySessions.userId, userId)))
		.limit(1);

	if (!existing) return { ok: false, error: 'NOT_FOUND' };

	let safeTodoId: string | null | undefined = undefined;
	if (input.todoId !== undefined) {
		if (!input.todoId || !existing.activityId) {
			safeTodoId = null;
		} else {
			const [ownedTodo] = await db
				.select({ id: activityTodos.id })
				.from(activityTodos)
				.where(
					and(
						eq(activityTodos.id, input.todoId),
						eq(activityTodos.activityId, existing.activityId),
						eq(activityTodos.userId, userId)
					)
				)
				.limit(1);
			safeTodoId = ownedTodo ? ownedTodo.id : null;
		}
	}

	await db
		.update(activitySessions)
		.set({
			startAt: input.startAt,
			endAt: input.endAt,
			...(safeTodoId !== undefined ? { todoId: safeTodoId } : {}),
			notes: input.notes?.trim() || null
		})
		.where(and(eq(activitySessions.id, sessionId), eq(activitySessions.userId, userId)));

	return { ok: true };
}

export async function deleteSession(
	userId: string,
	sessionId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(activitySessions)
		.where(and(eq(activitySessions.id, sessionId), eq(activitySessions.userId, userId)))
		.returning({ id: activitySessions.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
