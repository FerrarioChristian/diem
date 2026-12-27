import {
	and,
	asc,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	or,
	sql
} from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodoChecklistItems,
	activityTodos,
	categories,
	type FocusLevel,
	type TimeSlot,
	type TodoPriority,
	type TodoStatus
} from '#lib/server/db/schema.js';

export interface TodoChecklistItemView {
	id: string;
	label: string;
	completed: boolean;
	sortOrder: number;
}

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
	priority: TodoPriority;
	estimatedMinutes: number | null;
	plannedDate: string | null;
	dueDate: string | null;
	timeSlot: TimeSlot;
	preferredTime: string | null;
	allowOverlap: boolean;
	focusLevel: FocusLevel;
	focusLevelOverride: FocusLevel | null;
	sortOrder?: number;
	trackedSeconds: number;
	checklistItems: TodoChecklistItemView[];
	completedAt: string | null;
	createdAt: string;
}

const PRIORITY_ORDER_SQL = sql<number>`CASE ${activityTodos.priority} WHEN 'HIGH' THEN 0 WHEN 'NORMAL' THEN 1 ELSE 2 END`;

async function getChecklistItemsByTodoIds(
	todoIds: string[]
): Promise<Map<string, TodoChecklistItemView[]>> {
	if (todoIds.length === 0) return new Map();
	const rows = await db
		.select({
			id: activityTodoChecklistItems.id,
			todoId: activityTodoChecklistItems.todoId,
			label: activityTodoChecklistItems.label,
			completed: activityTodoChecklistItems.completed,
			sortOrder: activityTodoChecklistItems.sortOrder
		})
		.from(activityTodoChecklistItems)
		.where(inArray(activityTodoChecklistItems.todoId, todoIds))
		.orderBy(asc(activityTodoChecklistItems.sortOrder));

	const map = new Map<string, TodoChecklistItemView[]>();
	for (const r of rows) {
		const list = map.get(r.todoId) ?? [];
		list.push({
			id: r.id,
			label: r.label,
			completed: r.completed,
			sortOrder: r.sortOrder
		});
		map.set(r.todoId, list);
	}
	return map;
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
				priority: activityTodos.priority,
				estimatedMinutes: activityTodos.estimatedMinutes,
				plannedDate: activityTodos.plannedDate,
				dueDate: activityTodos.dueDate,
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
				asc(PRIORITY_ORDER_SQL),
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

	const checklistByTodo = await getChecklistItemsByTodoIds(todoRows.map((t) => t.id));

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
		priority: t.priority,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		dueDate: t.dueDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		checklistItems: checklistByTodo.get(t.id) ?? [],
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

async function getTrackedSecondsByTodoIds(
	userId: string,
	todoIds: string[]
): Promise<Map<string, number>> {
	if (todoIds.length === 0) return new Map();

	const rows = await db
		.select({
			todoId: activitySessions.todoId,
			totalSeconds: sql<number>`coalesce(sum(greatest(0, floor(extract(epoch from (coalesce(${activitySessions.endAt}, now()) - ${activitySessions.startAt}))))), 0)::int`
		})
		.from(activitySessions)
		.where(and(eq(activitySessions.userId, userId), inArray(activitySessions.todoId, todoIds)))
		.groupBy(activitySessions.todoId);

	const map = new Map<string, number>();
	for (const r of rows) {
		if (r.todoId) map.set(r.todoId, Number(r.totalSeconds) || 0);
	}
	return map;
}

export async function listPlannedTodosForRange(params: {
	userId: string;
	rangeStart: string;
	rangeEnd: string;
	includeOverdueOpenBefore?: string;
	includeTrackedSeconds?: boolean;
}): Promise<ActivityTodoView[]> {
	const {
		userId,
		rangeStart,
		rangeEnd,
		includeOverdueOpenBefore,
		includeTrackedSeconds = true
	} = params;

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
			priority: activityTodos.priority,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			dueDate: activityTodos.dueDate,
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
			asc(PRIORITY_ORDER_SQL),
			asc(activityTodos.sortOrder),
			asc(activityTodos.createdAt)
		);

	if (rows.length === 0) return [];

	const todoIds = rows.map((r) => r.id);
	const [secondsByTodo, checklistByTodo] = await Promise.all([
		includeTrackedSeconds
			? getTrackedSecondsByTodoIds(userId, todoIds)
			: Promise.resolve(new Map<string, number>()),
		getChecklistItemsByTodoIds(todoIds)
	]);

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
		priority: t.priority,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		dueDate: t.dueDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		checklistItems: checklistByTodo.get(t.id) ?? [],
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
			priority: activityTodos.priority,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			dueDate: activityTodos.dueDate,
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

	const todoIds = rows.map((r) => r.id);
	const [secondsByTodo, checklistByTodo] = await Promise.all([
		getTrackedSecondsByTodoIds(userId, todoIds),
		getChecklistItemsByTodoIds(todoIds)
	]);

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
		priority: t.priority,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		dueDate: t.dueDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		sortOrder: t.sortOrder,
		trackedSeconds: secondsByTodo.get(t.id) ?? 0,
		checklistItems: checklistByTodo.get(t.id) ?? [],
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
		priority?: TodoPriority;
		estimatedMinutes?: number | null;
		plannedDate?: string | null;
		dueDate?: string | null;
		timeSlot?: TimeSlot;
		preferredTime?: string | null;
		focusLevelOverride?: FocusLevel | null;
		checklistItems?: string[];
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

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(activityTodos)
			.values({
				userId,
				activityId,
				title: input.title.trim(),
				notes: input.notes?.trim() || null,
				priority: input.priority ?? 'NORMAL',
				estimatedMinutes: input.estimatedMinutes ?? null,
				plannedDate: input.plannedDate?.trim() || null,
				dueDate: input.dueDate?.trim() || null,
				timeSlot: input.timeSlot ?? 'FLEXIBLE',
				preferredTime: input.preferredTime?.trim() || null,
				focusLevelOverride: input.focusLevelOverride ?? null,
				sortOrder: nextSort
			})
			.returning({ id: activityTodos.id });

		const cleanSteps = (input.checklistItems ?? []).map((s) => s.trim()).filter(Boolean);
		if (cleanSteps.length > 0) {
			await tx.insert(activityTodoChecklistItems).values(
				cleanSteps.map((label, idx) => ({
					todoId: created.id,
					label,
					completed: false,
					sortOrder: idx
				}))
			);
		}

		return { ok: true as const, id: created.id };
	});
}

export async function updateTodo(
	userId: string,
	todoId: string,
	input: {
		title: string;
		notes?: string | null;
		priority?: TodoPriority;
		estimatedMinutes?: number | null;
		plannedDate?: string | null;
		dueDate?: string | null;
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
			...(input.priority ? { priority: input.priority } : {}),
			estimatedMinutes: input.estimatedMinutes ?? null,
			plannedDate: input.plannedDate?.trim() || null,
			...(input.dueDate !== undefined ? { dueDate: input.dueDate?.trim() || null } : {}),
			timeSlot: input.timeSlot ?? 'FLEXIBLE',
			preferredTime: input.preferredTime?.trim() || null,
			focusLevelOverride: input.focusLevelOverride ?? null
		})
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.returning({ id: activityTodos.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function mutateTodoChecklist(
	userId: string,
	todoId: string,
	cmd:
		| { action: 'toggle'; itemId: string; completed: boolean }
		| { action: 'add'; label: string }
		| { action: 'remove'; itemId: string }
): Promise<{ ok: true; item?: TodoChecklistItemView } | { ok: false; error: 'NOT_FOUND' }> {
	const [owned] = await db
		.select({ id: activityTodos.id })
		.from(activityTodos)
		.where(and(eq(activityTodos.id, todoId), eq(activityTodos.userId, userId)))
		.limit(1);

	if (!owned) return { ok: false, error: 'NOT_FOUND' };

	if (cmd.action === 'add') {
		const existing = await db
			.select({ sortOrder: activityTodoChecklistItems.sortOrder })
			.from(activityTodoChecklistItems)
			.where(eq(activityTodoChecklistItems.todoId, todoId));
		const nextOrder = existing.length > 0 ? Math.max(...existing.map((e) => e.sortOrder)) + 1 : 0;
		const [created] = await db
			.insert(activityTodoChecklistItems)
			.values({
				todoId,
				label: cmd.label.trim(),
				completed: false,
				sortOrder: nextOrder
			})
			.returning({
				id: activityTodoChecklistItems.id,
				label: activityTodoChecklistItems.label,
				completed: activityTodoChecklistItems.completed,
				sortOrder: activityTodoChecklistItems.sortOrder
			});
		return { ok: true, item: created };
	}

	if (cmd.action === 'toggle') {
		const updated = await db
			.update(activityTodoChecklistItems)
			.set({ completed: cmd.completed })
			.where(
				and(
					eq(activityTodoChecklistItems.id, cmd.itemId),
					eq(activityTodoChecklistItems.todoId, todoId)
				)
			)
			.returning({ id: activityTodoChecklistItems.id });
		if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
		return { ok: true };
	}

	const deleted = await db
		.delete(activityTodoChecklistItems)
		.where(
			and(
				eq(activityTodoChecklistItems.id, cmd.itemId),
				eq(activityTodoChecklistItems.todoId, todoId)
			)
		)
		.returning({ id: activityTodoChecklistItems.id });
	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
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
			priority: activityTodos.priority,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			dueDate: activityTodos.dueDate,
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
		.orderBy(
			asc(PRIORITY_ORDER_SQL),
			asc(activities.name),
			asc(activityTodos.sortOrder),
			asc(activityTodos.createdAt)
		);

	const checklistByTodo = await getChecklistItemsByTodoIds(rows.map((r) => r.id));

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
		priority: t.priority,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		dueDate: t.dueDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		trackedSeconds: 0,
		checklistItems: checklistByTodo.get(t.id) ?? [],
		completedAt: t.completedAt ? t.completedAt.toISOString() : null,
		createdAt: t.createdAt.toISOString()
	}));
}

export async function listUnplannedDueTodos(
	userId: string,
	upToDateStr: string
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
			priority: activityTodos.priority,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			dueDate: activityTodos.dueDate,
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
				isNull(activityTodos.plannedDate),
				isNotNull(activityTodos.dueDate),
				lte(activityTodos.dueDate, upToDateStr)
			)
		)
		.orderBy(asc(activityTodos.dueDate), asc(PRIORITY_ORDER_SQL), asc(activityTodos.createdAt));

	if (rows.length === 0) return [];
	const checklistByTodo = await getChecklistItemsByTodoIds(rows.map((r) => r.id));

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
		priority: t.priority,
		estimatedMinutes: t.estimatedMinutes,
		plannedDate: t.plannedDate,
		dueDate: t.dueDate,
		timeSlot: t.timeSlot,
		preferredTime: t.preferredTime,
		allowOverlap: t.allowOverlap,
		focusLevel: t.focusLevelOverride ?? t.activityFocus,
		focusLevelOverride: t.focusLevelOverride,
		trackedSeconds: 0,
		checklistItems: checklistByTodo.get(t.id) ?? [],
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
			priority: activityTodos.priority,
			estimatedMinutes: activityTodos.estimatedMinutes,
			plannedDate: activityTodos.plannedDate,
			dueDate: activityTodos.dueDate,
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

	const [sessionRows, checklistMap] = await Promise.all([
		db
			.select({
				id: activitySessions.id,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt,
				notes: activitySessions.notes
			})
			.from(activitySessions)
			.where(and(eq(activitySessions.todoId, todoId), eq(activitySessions.userId, userId)))
			.orderBy(desc(activitySessions.startAt)),
		getChecklistItemsByTodoIds([todoId])
	]);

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
			priority: row.priority,
			estimatedMinutes: row.estimatedMinutes,
			plannedDate: row.plannedDate,
			dueDate: row.dueDate,
			timeSlot: row.timeSlot,
			preferredTime: row.preferredTime,
			allowOverlap: row.allowOverlap,
			focusLevel: row.focusLevelOverride ?? row.activityFocus,
			focusLevelOverride: row.focusLevelOverride,
			trackedSeconds,
			checklistItems: checklistMap.get(todoId) ?? [],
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
