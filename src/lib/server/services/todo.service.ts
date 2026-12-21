import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, ne, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodos,
	categories,
	type FocusLevel,
	type TimeSlot,
	type TodoStatus
} from '#lib/server/db/schema.js';

export interface ActivityTodoView {
	id: string;
	activityId: string;
	activityName: string;
	categoryId?: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	title: string;
	notes: string | null;
	status: TodoStatus;
	estimatedMinutes: number | null;
	plannedDate: string | null;
	timeSlot: TimeSlot;
	preferredTime: string | null;
	allowOverlap: boolean;
	focusLevel: FocusLevel;
	focusLevelOverride: FocusLevel | null;
	sortOrder?: number;
	trackedSeconds: number;
	completedAt: string | null;
	createdAt: string;
}

export interface CompactTodoRef {
	id: string;
	title: string;
	estimatedMinutes: number | null;
	plannedDate: string | null;
}

export async function listTodosForActivity(
	userId: string,
	activityId: string
): Promise<ActivityTodoView[]> {
	const [todoRows, sessionRows] = await Promise.all([
		db
			.select({
				id: activityTodos.id,
				activityId: activityTodos.activityId,
				activityName: activities.name,
				activityFocus: activities.focusLevel,
				categoryId: activities.categoryId,
				categoryName: categories.name,
				categoryColor: categories.color,
				categoryIcon: categories.icon,
				title: activityTodos.title,
				notes: activityTodos.notes,
				status: activityTodos.status,
				estimatedMinutes: activityTodos.estimatedMinutes,
				plannedDate: activityTodos.plannedDate,
				timeSlot: activityTodos.timeSlot,
				preferredTime: activityTodos.preferredTime,
				allowOverlap: activityTodos.allowOverlap,
				focusLevelOverride: activityTodos.focusLevelOverride,
				sortOrder: activityTodos.sortOrder,
				completedAt: activityTodos.completedAt,
				createdAt: activityTodos.createdAt
			})
			.from(activityTodos)
			.innerJoin(activities, eq(activityTodos.activityId, activities.id))
			.leftJoin(categories, eq(activities.categoryId, categories.id))
			.where(and(eq(activityTodos.userId, userId), eq(activityTodos.activityId, activityId)))
			.orderBy(
				asc(activityTodos.status),
				asc(activityTodos.sortOrder),
				asc(activityTodos.createdAt)
			),
		db
			.select({
				todoId: activitySessions.todoId,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt
			})
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, userId),
					eq(activitySessions.activityId, activityId),
					isNotNull(activitySessions.todoId)
				)
			)
	]);

	const nowMs = Date.now();
	const secondsByTodo = new Map<string, number>();
	for (const s of sessionRows) {
		if (!s.todoId) continue;
		const endMs = s.endAt ? s.endAt.getTime() : nowMs;
		const sec = Math.max(0, Math.floor((endMs - s.startAt.getTime()) / 1000));
		secondsByTodo.set(s.todoId, (secondsByTodo.get(s.todoId) ?? 0) + sec);
	}

	return todoRows.map((t) => ({
		id: t.id,
		activityId: t.activityId,
		activityName: t.activityName,
		categoryId: t.categoryId,
		categoryName: t.categoryName,
		categoryColor: t.categoryColor ?? 'slate',
		categoryIcon: t.categoryIcon ?? 'folder',
		title: t.title,
		notes: t.notes,
		status: t.status,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		completedAt: t.completedAt ? t.completedAt.toISOString() : null,
		createdAt: t.createdAt.toISOString()
	}));
}

export async function listOpenTodosByActivity(
	userId: string
): Promise<Map<string, CompactTodoRef[]>> {
	const rows = await db
		.select({
			id: activityTodos.id,
			activityId: activityTodos.activityId,
			title: activityTodos.title,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate
		})
		.from(activityTodos)
		.where(and(eq(activityTodos.userId, userId), ne(activityTodos.status, 'DONE')))
		.orderBy(asc(activityTodos.sortOrder), asc(activityTodos.createdAt));

	const map = new Map<string, CompactTodoRef[]>();
	for (const r of rows) {
		const list = map.get(r.activityId) ?? [];
		list.push({
			id: r.id,
			title: r.title,
			estimatedMinutes: r.estimatedMinutes,
			plannedDate: r.plannedDate
		});
		map.set(r.activityId, list);
	}
	return map;
}

export async function listPlannedTodosForRange(params: {
	userId: string;
	rangeStart: string;
	rangeEnd: string;
	includeOverdueOpenBefore?: string;
}): Promise<ActivityTodoView[]> {
	const { userId, rangeStart, rangeEnd, includeOverdueOpenBefore } = params;

	const dateFilter = includeOverdueOpenBefore
		? or(
				and(gte(activityTodos.plannedDate, rangeStart), lte(activityTodos.plannedDate, rangeEnd)),
				and(
					isNotNull(activityTodos.plannedDate),
					lte(activityTodos.plannedDate, includeOverdueOpenBefore),
					ne(activityTodos.status, 'DONE')
				)
			)
		: and(gte(activityTodos.plannedDate, rangeStart), lte(activityTodos.plannedDate, rangeEnd));

	const rows = await db
		.select({
			id: activityTodos.id,
			activityId: activityTodos.activityId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryId: activities.categoryId,
			categoryName: categories.name,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			title: activityTodos.title,
			notes: activityTodos.notes,
			status: activityTodos.status,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			timeSlot: activityTodos.timeSlot,
			preferredTime: activityTodos.preferredTime,
			allowOverlap: activityTodos.allowOverlap,
			focusLevelOverride: activityTodos.focusLevelOverride,
			sortOrder: activityTodos.sortOrder,
			completedAt: activityTodos.completedAt,
			createdAt: activityTodos.createdAt
		})
		.from(activityTodos)
		.innerJoin(activities, eq(activityTodos.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.where(and(eq(activityTodos.userId, userId), isNull(activities.archivedAt), dateFilter))
		.orderBy(
			asc(activityTodos.plannedDate),
			asc(activityTodos.sortOrder),
			asc(activityTodos.createdAt)
		);

	if (rows.length === 0) return [];

	const sessionRows = await db
		.select({
			todoId: activitySessions.todoId,
			startAt: activitySessions.startAt,
			endAt: activitySessions.endAt
		})
		.from(activitySessions)
		.where(and(eq(activitySessions.userId, userId), isNotNull(activitySessions.todoId)));

	const nowMs = Date.now();
	const secondsByTodo = new Map<string, number>();
	for (const s of sessionRows) {
		if (!s.todoId) continue;
		const endMs = s.endAt ? s.endAt.getTime() : nowMs;
		const sec = Math.max(0, Math.floor((endMs - s.startAt.getTime()) / 1000));
		secondsByTodo.set(s.todoId, (secondsByTodo.get(s.todoId) ?? 0) + sec);
	}

	return rows.map((t) => ({
		id: t.id,
		activityId: t.activityId,
		activityName: t.activityName,
		categoryId: t.categoryId,
		categoryName: t.categoryName,
		categoryColor: t.categoryColor ?? 'slate',
		categoryIcon: t.categoryIcon ?? 'folder',
		title: t.title,
		notes: t.notes,
		status: t.status,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		completedAt: t.completedAt ? t.completedAt.toISOString() : null,
		createdAt: t.createdAt.toISOString()
	}));
}

export async function listCompletedTodosInRange(
	userId: string,
	startUtc: Date,
	endUtc: Date
): Promise<ActivityTodoView[]> {
	const rows = await db
		.select({
			id: activityTodos.id,
			activityId: activityTodos.activityId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryId: activities.categoryId,
			categoryName: categories.name,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			title: activityTodos.title,
			notes: activityTodos.notes,
			status: activityTodos.status,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			timeSlot: activityTodos.timeSlot,
			preferredTime: activityTodos.preferredTime,
			allowOverlap: activityTodos.allowOverlap,
			focusLevelOverride: activityTodos.focusLevelOverride,
			sortOrder: activityTodos.sortOrder,
			completedAt: activityTodos.completedAt,
			createdAt: activityTodos.createdAt
		})
		.from(activityTodos)
		.innerJoin(activities, eq(activityTodos.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.where(
			and(
				eq(activityTodos.userId, userId),
				isNull(activities.archivedAt),
				eq(activityTodos.status, 'DONE'),
				gte(activityTodos.completedAt, startUtc),
				lt(activityTodos.completedAt, endUtc)
			)
		)
		.orderBy(desc(activityTodos.completedAt));

	if (rows.length === 0) return [];

	const sessionRows = await db
		.select({
			todoId: activitySessions.todoId,
			startAt: activitySessions.startAt,
			endAt: activitySessions.endAt
		})
		.from(activitySessions)
		.where(and(eq(activitySessions.userId, userId), isNotNull(activitySessions.todoId)));

	const nowMs = Date.now();
	const secondsByTodo = new Map<string, number>();
	for (const s of sessionRows) {
		if (!s.todoId) continue;
		const endMs = s.endAt ? s.endAt.getTime() : nowMs;
		const sec = Math.max(0, Math.floor((endMs - s.startAt.getTime()) / 1000));
		secondsByTodo.set(s.todoId, (secondsByTodo.get(s.todoId) ?? 0) + sec);
	}

	return rows.map((t) => ({
		id: t.id,
		activityId: t.activityId,
		activityName: t.activityName,
		categoryId: t.categoryId,
		categoryName: t.categoryName,
		categoryColor: t.categoryColor ?? 'slate',
		categoryIcon: t.categoryIcon ?? 'folder',
		title: t.title,
		notes: t.notes,
		status: t.status,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		completedAt: t.completedAt ? t.completedAt.toISOString() : null,
		createdAt: t.createdAt.toISOString()
	}));
}

export async function createTodo(
	userId: string,
	activityId: string,
	input: {
		title: string;
		notes?: string | null;
		estimatedMinutes?: number | null;
		plannedDate?: string | null;
		timeSlot?: TimeSlot;
		preferredTime?: string | null;
		focusLevelOverride?: FocusLevel | null;
	}
): Promise<{ ok: true; id: string } | { ok: false; error: 'ACTIVITY_NOT_FOUND' }> {
	const [owned] = await db
		.select({ id: activities.id })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);

	if (!owned) return { ok: false, error: 'ACTIVITY_NOT_FOUND' };

	const existing = await db
		.select({ sortOrder: activityTodos.sortOrder })
		.from(activityTodos)
		.where(and(eq(activityTodos.activityId, activityId), eq(activityTodos.userId, userId)));
	const nextSort = existing.length > 0 ? Math.max(...existing.map((e) => e.sortOrder)) + 1 : 0;

	const [created] = await db
		.insert(activityTodos)
		.values({
			userId,
			activityId,
			title: input.title.trim(),
			notes: input.notes?.trim() || null,
			estimatedMinutes: input.estimatedMinutes ?? null,
			plannedDate: input.plannedDate?.trim() || null,
			timeSlot: input.timeSlot ?? 'FLEXIBLE',
			preferredTime: input.preferredTime?.trim() || null,
			focusLevelOverride: input.focusLevelOverride ?? null,
			sortOrder: nextSort
		})
		.returning({ id: activityTodos.id });

	return { ok: true, id: created.id };
}

export async function updateTodo(
	userId: string,
	todoId: string,
	input: {
		title: string;
		notes?: string | null;
		estimatedMinutes?: number | null;
		plannedDate?: string | null;
		timeSlot?: TimeSlot;
		preferredTime?: string | null;
		focusLevelOverride?: FocusLevel | null;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(activityTodos)
		.set({
			title: input.title.trim(),
			notes: input.notes?.trim() || null,
			estimatedMinutes: input.estimatedMinutes ?? null,
			plannedDate: input.plannedDate?.trim() || null,
			timeSlot: input.timeSlot ?? 'FLEXIBLE',
			preferredTime: input.preferredTime?.trim() || null,
			focusLevelOverride: input.focusLevelOverride ?? null
		})
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.returning({ id: activityTodos.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function toggleTodoStatus(
	userId: string,
	todoId: string
): Promise<{ ok: true; status: TodoStatus } | { ok: false; error: 'NOT_FOUND' }> {
	const [existing] = await db
		.select({ id: activityTodos.id, status: activityTodos.status })
		.from(activityTodos)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.limit(1);

	if (!existing) return { ok: false, error: 'NOT_FOUND' };

	const nextStatus: TodoStatus = existing.status === 'DONE' ? 'OPEN' : 'DONE';
	await db
		.update(activityTodos)
		.set({
			status: nextStatus,
			completedAt: nextStatus === 'DONE' ? new Date() : null
		})
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)));

	return { ok: true, status: nextStatus };
}

export async function postponeTodo(
	userId: string,
	todoId: string,
	plannedDate: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	return rescheduleTodo(userId, todoId, plannedDate);
}

export async function rescheduleTodo(
	userId: string,
	todoId: string,
	plannedDate: string | null,
	preferredTime?: string | null
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const setValues: Partial<{ plannedDate: string | null; preferredTime: string | null }> = {};
	if (plannedDate !== undefined) setValues.plannedDate = plannedDate;
	if (preferredTime !== undefined) setValues.preferredTime = preferredTime?.trim() || null;

	const updated = await db
		.update(activityTodos)
		.set(setValues)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.returning({ id: activityTodos.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function listUnscheduledOpenTodos(userId: string): Promise<ActivityTodoView[]> {
	const rows = await db
		.select({
			id: activityTodos.id,
			activityId: activityTodos.activityId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryId: activities.categoryId,
			categoryName: categories.name,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			title: activityTodos.title,
			notes: activityTodos.notes,
			status: activityTodos.status,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			timeSlot: activityTodos.timeSlot,
			preferredTime: activityTodos.preferredTime,
			allowOverlap: activityTodos.allowOverlap,
			focusLevelOverride: activityTodos.focusLevelOverride,
			sortOrder: activityTodos.sortOrder,
			completedAt: activityTodos.completedAt,
			createdAt: activityTodos.createdAt
		})
		.from(activityTodos)
		.innerJoin(activities, eq(activityTodos.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.where(
			and(
				eq(activityTodos.userId, userId),
				isNull(activities.archivedAt),
				ne(activityTodos.status, 'DONE'),
				isNull(activityTodos.plannedDate)
			)
		)
		.orderBy(asc(activities.name), asc(activityTodos.sortOrder), asc(activityTodos.createdAt));

	return rows.map((t) => ({
		id: t.id,
		activityId: t.activityId,
		activityName: t.activityName,
		categoryId: t.categoryId,
		categoryName: t.categoryName,
		categoryColor: t.categoryColor ?? 'slate',
		categoryIcon: t.categoryIcon ?? 'folder',
		title: t.title,
		notes: t.notes,
		status: t.status,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		trackedSeconds: 0,
		completedAt: t.completedAt ? t.completedAt.toISOString() : null,
		createdAt: t.createdAt.toISOString()
	}));
}

export async function updateTodoSchedule(
	userId: string,
	todoId: string,
	input: {
		plannedDate?: string | null;
		preferredTime?: string | null;
		estimatedMinutes?: number | null;
		timeSlot?: TimeSlot;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const setValues: Partial<{
		plannedDate: string | null;
		preferredTime: string | null;
		estimatedMinutes: number | null;
		timeSlot: TimeSlot;
	}> = {};
	if (input.plannedDate !== undefined) setValues.plannedDate = input.plannedDate;
	if (input.preferredTime !== undefined)
		setValues.preferredTime = input.preferredTime?.trim() || null;
	if (input.estimatedMinutes !== undefined) setValues.estimatedMinutes = input.estimatedMinutes;
	if (input.timeSlot !== undefined) setValues.timeSlot = input.timeSlot;
	if (Object.keys(setValues).length === 0) return { ok: true };

	const updated = await db
		.update(activityTodos)
		.set(setValues)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.returning({ id: activityTodos.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export interface TodoSessionRow {
	id: string;
	startAt: string;
	endAt: string | null;
	durationSeconds: number;
	notes: string | null;
}

export interface TodoDetailView {
	todo: ActivityTodoView & { activityFocusLevel: FocusLevel };
	sessions: TodoSessionRow[];
	isTrackingNow: boolean;
}

export async function getTodoDetails(
	userId: string,
	todoId: string
): Promise<TodoDetailView | null> {
	const [row] = await db
		.select({
			id: activityTodos.id,
			activityId: activityTodos.activityId,
			activityName: activities.name,
			activityFocus: activities.focusLevel,
			categoryId: activities.categoryId,
			categoryName: categories.name,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			title: activityTodos.title,
			notes: activityTodos.notes,
			status: activityTodos.status,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			timeSlot: activityTodos.timeSlot,
			preferredTime: activityTodos.preferredTime,
			allowOverlap: activityTodos.allowOverlap,
			focusLevelOverride: activityTodos.focusLevelOverride,
			sortOrder: activityTodos.sortOrder,
			completedAt: activityTodos.completedAt,
			createdAt: activityTodos.createdAt
		})
		.from(activityTodos)
		.innerJoin(activities, eq(activityTodos.activityId, activities.id))
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.limit(1);

	if (!row) return null;

	const sessionRows = await db
		.select({
			id: activitySessions.id,
			startAt: activitySessions.startAt,
			endAt: activitySessions.endAt,
			notes: activitySessions.notes
		})
		.from(activitySessions)
		.where(and(eq(activitySessions.todoId, todoId), eq(activitySessions.userId, userId)))
		.orderBy(desc(activitySessions.startAt));

	const nowMs = Date.now();
	let trackedSeconds = 0;
	let isTrackingNow = false;

	const sessions: TodoSessionRow[] = sessionRows.map((s) => {
		if (s.endAt === null) isTrackingNow = true;
		const endMs = s.endAt ? s.endAt.getTime() : nowMs;
		const durationSeconds = Math.max(0, Math.floor((endMs - s.startAt.getTime()) / 1000));
		trackedSeconds += durationSeconds;
		return {
			id: s.id,
			startAt: s.startAt.toISOString(),
			endAt: s.endAt ? s.endAt.toISOString() : null,
			durationSeconds,
			notes: s.notes
		};
	});

	return {
		todo: {
			id: row.id,
			activityId: row.activityId,
			activityName: row.activityName,
			activityFocusLevel: row.activityFocus,
			categoryName: row.categoryName,
			categoryColor: row.categoryColor ?? 'slate',
			categoryIcon: row.categoryIcon ?? 'folder',
			title: row.title,
			notes: row.notes,
			status: row.status,
			estimatedMinutes: row.estimatedMinutes,
			plannedDate: row.plannedDate,
			timeSlot: row.timeSlot,
			preferredTime: row.preferredTime,
			allowOverlap: row.allowOverlap,
			focusLevel: row.focusLevelOverride ?? row.activityFocus,
			focusLevelOverride: row.focusLevelOverride,
			trackedSeconds,
			completedAt: row.completedAt ? row.completedAt.toISOString() : null,
			createdAt: row.createdAt.toISOString()
		},
		sessions,
		isTrackingNow
	};
}

export async function deleteTodo(
	userId: string,
	todoId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(activityTodos)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.returning({ id: activityTodos.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
