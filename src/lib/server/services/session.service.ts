import { and, asc, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodos,
	categories,
	dailyPlanItems,
	type FocusLevel
} from '#lib/server/db/schema.js';

export interface ActiveSessionOpenTodo {
	id: string;
	title: string;
	plannedDate: string | null;
	estimatedMinutes: number | null;
}

export interface ActiveSessionView {
	id: string;
	activityId: string | null;
	planItemId: string | null;
	activityName: string;
	categoryName: string | null;
	categoryColor: string;
	focusLevel: FocusLevel;
	todoId: string | null;
	todoTitle: string | null;
	openTodos: ActiveSessionOpenTodo[];
	startAt: string;
	pomodoroDurationMinutes: number | null;
	pomodoroEndAt: string | null;
}

const planCategories = alias(categories, 'plan_categories');

export async function listActiveSessions(userId: string): Promise<ActiveSessionView[]> {
	const rows = await db
		.select({
			id: activitySessions.id,
			activityId: activitySessions.activityId,
			planItemId: activitySessions.planItemId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryName: categories.name,
			categoryColor: categories.color,
			planTitle: dailyPlanItems.title,
			planType: dailyPlanItems.itemType,
			planCategoryName: planCategories.name,
			planCategoryColor: planCategories.color,
			todoId: activitySessions.todoId,
			todoTitle: activityTodos.title,
			todoFocusOverride: activityTodos.focusLevelOverride,
			startAt: activitySessions.startAt,
			pomodoroDurationMinutes: activitySessions.pomodoroDurationMinutes,
			pomodoroEndAt: activitySessions.pomodoroEndAt
		})
		.from(activitySessions)
		.leftJoin(activities, eq(activitySessions.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.leftJoin(dailyPlanItems, eq(activitySessions.planItemId, dailyPlanItems.id))
		.leftJoin(planCategories, eq(dailyPlanItems.categoryId, planCategories.id))
		.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
		.where(and(eq(activitySessions.userId, userId), isNull(activitySessions.endAt)))
		.orderBy(desc(activitySessions.startAt));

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

		return {
			id: r.id,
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
			startAt: r.startAt.toISOString(),
			pomodoroDurationMinutes: r.pomodoroDurationMinutes ?? null,
			pomodoroEndAt: r.pomodoroEndAt ? r.pomodoroEndAt.toISOString() : null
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
		if (toStop.length > 0) {
			const now = new Date();
			await tx
				.update(activitySessions)
				.set({ endAt: now })
				.where(
					and(
						eq(activitySessions.userId, userId),
						inArray(activitySessions.activityId, toStop),
						isNull(activitySessions.endAt)
					)
				);
		}

		const [existing] = await tx
			.select({ id: activitySessions.id })
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, userId),
					eq(activitySessions.activityId, activityId),
					isNull(activitySessions.endAt)
				)
			)
			.limit(1);

		if (existing) return { ok: false, error: 'ALREADY_ACTIVE' };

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
				endAt: null,
				pomodoroDurationMinutes: pomoMins,
				pomodoroEndAt: pomoMins ? new Date(startedAt.getTime() + pomoMins * 60_000) : null
			})
			.returning({ id: activitySessions.id });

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

		const toStop = (opts?.stopActivityIds ?? []).filter((id) => id !== planItemId);
		if (toStop.length > 0) {
			const now = new Date();
			await tx
				.update(activitySessions)
				.set({ endAt: now })
				.where(
					and(
						eq(activitySessions.userId, userId),
						or(
							inArray(activitySessions.activityId, toStop),
							inArray(activitySessions.planItemId, toStop)
						),
						isNull(activitySessions.endAt)
					)
				);
		}

		const [existing] = await tx
			.select({ id: activitySessions.id })
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, userId),
					eq(activitySessions.planItemId, planItemId),
					isNull(activitySessions.endAt)
				)
			)
			.limit(1);

		if (existing) return { ok: false, error: 'ALREADY_ACTIVE' };

		const now = new Date();
		const pomoMins =
			opts?.pomodoroMinutes && opts.pomodoroMinutes > 0 ? Math.round(opts.pomodoroMinutes) : null;
		const pomoEndAt = pomoMins ? new Date(now.getTime() + pomoMins * 60_000) : null;

		const [created] = await tx
			.insert(activitySessions)
			.values({
				userId,
				activityId: planItem.activityId ?? null,
				planItemId,
				todoId: null,
				startAt: now,
				pomodoroDurationMinutes: pomoMins,
				pomodoroEndAt: pomoEndAt
			})
			.returning({ id: activitySessions.id });

		return { ok: true, sessionId: created.id, todoId: null };
	});
}

/** Updates, extends, or clears the Pomodoro countdown attached to a live activity or event session. */
export async function updateSessionPomodoro(
	userId: string,
	targetId: string,
	input: { durationMinutes?: number; extendMinutes?: number; clear?: boolean }
): Promise<{ ok: true } | { ok: false; error: 'NOT_ACTIVE' }> {
	const [active] = await db
		.select({
			id: activitySessions.id,
			pomodoroDurationMinutes: activitySessions.pomodoroDurationMinutes,
			pomodoroEndAt: activitySessions.pomodoroEndAt
		})
		.from(activitySessions)
		.where(
			and(
				eq(activitySessions.userId, userId),
				or(eq(activitySessions.activityId, targetId), eq(activitySessions.planItemId, targetId)),
				isNull(activitySessions.endAt)
			)
		)
		.limit(1);

	if (!active) return { ok: false, error: 'NOT_ACTIVE' };

	const nowMs = Date.now();
	if (input.clear) {
		await db
			.update(activitySessions)
			.set({ pomodoroDurationMinutes: null, pomodoroEndAt: null })
			.where(and(eq(activitySessions.id, active.id), eq(activitySessions.userId, userId)));
		return { ok: true };
	}

	if (input.extendMinutes && input.extendMinutes > 0) {
		const extra = Math.round(input.extendMinutes);
		const baseEndMs = active.pomodoroEndAt
			? Math.max(nowMs, active.pomodoroEndAt.getTime())
			: nowMs;
		const nextEndAt = new Date(baseEndMs + extra * 60_000);
		const nextDuration = (active.pomodoroDurationMinutes ?? 25) + extra;
		await db
			.update(activitySessions)
			.set({ pomodoroDurationMinutes: nextDuration, pomodoroEndAt: nextEndAt })
			.where(and(eq(activitySessions.id, active.id), eq(activitySessions.userId, userId)));
		return { ok: true };
	}

	const mins = Math.max(1, Math.round(input.durationMinutes ?? 25));
	await db
		.update(activitySessions)
		.set({
			pomodoroDurationMinutes: mins,
			pomodoroEndAt: new Date(nowMs + mins * 60_000)
		})
		.where(and(eq(activitySessions.id, active.id), eq(activitySessions.userId, userId)));

	return { ok: true };
}

export async function stopActivitySession(
	userId: string,
	targetId: string,
	opts?: {
		notes?: string | null;
		markTodoDone?: boolean;
		completedTodoIds?: string[];
		markPlanItemDone?: boolean;
		nextTodoTitle?: string | null;
		nextTodoPlannedDate?: string | null;
		nextTodoEstimatedMinutes?: number | null;
	}
): Promise<{ ok: true; sessionId: string } | { ok: false; error: 'NOT_ACTIVE' }> {
	return db.transaction(async (tx) => {
		const [active] = await tx
			.select({
				id: activitySessions.id,
				activityId: activitySessions.activityId,
				startAt: activitySessions.startAt,
				todoId: activitySessions.todoId,
				planItemId: activitySessions.planItemId
			})
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, userId),
					or(
						eq(activitySessions.activityId, targetId),
						eq(activitySessions.planItemId, targetId),
						eq(activitySessions.todoId, targetId),
						eq(activitySessions.id, targetId)
					),
					isNull(activitySessions.endAt)
				)
			)
			.limit(1);

		if (!active) return { ok: false, error: 'NOT_ACTIVE' };

		const now = new Date();
		const endAt = now.getTime() < active.startAt.getTime() ? active.startAt : now;

		await tx
			.update(activitySessions)
			.set({
				endAt,
				...(opts?.notes !== undefined ? { notes: opts.notes?.trim() || null } : {})
			})
			.where(and(eq(activitySessions.id, active.id), eq(activitySessions.userId, userId)));

		const todoIdsToComplete = new Set<string>(opts?.completedTodoIds ?? []);
		if (active.todoId && opts?.markTodoDone) {
			todoIdsToComplete.add(active.todoId);
		}

		if (active.activityId && todoIdsToComplete.size > 0) {
			await tx
				.update(activityTodos)
				.set({ status: 'DONE', completedAt: now })
				.where(
					and(
						eq(activityTodos.userId, userId),
						eq(activityTodos.activityId, active.activityId),
						inArray(activityTodos.id, [...todoIdsToComplete])
					)
				);
		}

		if (active.todoId && !todoIdsToComplete.has(active.todoId)) {
			await tx
				.update(activityTodos)
				.set({ status: 'OPEN' })
				.where(
					and(
						eq(activityTodos.id, active.todoId),
						eq(activityTodos.userId, userId),
						eq(activityTodos.status, 'IN_PROGRESS')
					)
				);
		}

		if (active.planItemId && opts?.markPlanItemDone) {
			await tx
				.update(dailyPlanItems)
				.set({ completed: true })
				.where(and(eq(dailyPlanItems.id, active.planItemId), eq(dailyPlanItems.userId, userId)));
		}

		if (active.activityId && opts?.nextTodoTitle && opts.nextTodoTitle.trim().length > 0) {
			await tx.insert(activityTodos).values({
				userId,
				activityId: active.activityId,
				title: opts.nextTodoTitle.trim(),
				plannedDate: opts.nextTodoPlannedDate?.trim() || null,
				estimatedMinutes: opts.nextTodoEstimatedMinutes ?? null,
				status: 'OPEN'
			});
		}

		return { ok: true, sessionId: active.id };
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
