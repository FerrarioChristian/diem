import { and, asc, desc, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTags,
	activityTodos,
	categories,
	type FocusLevel
} from '#lib/server/db/schema.js';
import { computeDurationCalibration, type DurationCalibration } from '#lib/domain/calibration.js';
import { clipSessionSecondsToRange } from '#lib/domain/intervals.js';
import { computeActivityDetailStats, type ActivityDetailStats } from '#lib/domain/stats.js';
import { addDays, startOfIsoWeek, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';
import { verifyOwnedCategoryId } from '#lib/server/db/ownership.js';
import { getOrCreateCategory } from './category.service.js';
import { stopActivitySession } from './session.service.js';
import { listTagsForActivities, resolveOrCreateTagIds, type TagRef } from './tag.service.js';
import {
	listOpenTodosByActivity,
	listTodosForActivity,
	type ActivityTodoView,
	type CompactTodoRef
} from './todo.service.js';

export interface ActivitySummaryItem {
	id: string;
	name: string;
	description: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	focusLevel: FocusLevel;
	defaultEstimatedMinutes: number | null;
	isFavorite: boolean;
	archivedAt: string | null;
	activeSessionStartAt: string | null;
	activeTodoTitle: string | null;
	weekSeconds: number;
	totalSeconds: number;
	openTodoCount: number;
	openTodos: CompactTodoRef[];
	tags: TagRef[];
}

export interface ActivitySessionRow {
	id: string;
	startAt: string;
	endAt: string | null;
	durationSeconds: number;
	todoId: string | null;
	todoTitle: string | null;
	notes: string | null;
}

export const DEFAULT_ACTIVITY_SESSIONS_PAGE_SIZE = 30;
const MAX_ACTIVITY_SESSIONS_PAGE_SIZE = 100;

export interface ActivitySessionsPage {
	sessions: ActivitySessionRow[];
	totalCount: number;
	hasMore: boolean;
}

export interface ActivityDetailView {
	id: string;
	name: string;
	description: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	defaultEstimatedMinutes: number | null;
	isFavorite: boolean;
	archivedAt: string | null;
	activeSessionStartAt: string | null;
	activeTodoId: string | null;
	activeTodoTitle: string | null;
	stats: ActivityDetailStats;
	calibration: DurationCalibration | null;
	todos: ActivityTodoView[];
	sessions: ActivitySessionRow[];
	totalSessionCount: number;
	hasMoreSessions: boolean;
	tags: TagRef[];
}

export async function listActivitiesWithSummary(
	userId: string,
	timeZone: string
): Promise<ActivitySummaryItem[]> {
	const now = new Date();
	const todayStr = toLocalDateString(now, timeZone);
	const mondayStr = startOfIsoWeek(todayStr);
	const weekStartUtc = zonedDateTimeToUtc(mondayStr, 0, 0, 0, timeZone);
	const weekEndUtc = zonedDateTimeToUtc(addDays(mondayStr, 7), 0, 0, 0, timeZone);

	const [actRows, totalSessionRows, weekOrActiveSessions, openTodosMap] = await Promise.all([
		db
			.select({
				id: activities.id,
				name: activities.name,
				description: activities.description,
				categoryId: activities.categoryId,
				categoryName: categories.name,
				categoryColor: categories.color,
				focusLevel: activities.focusLevel,
				defaultEstimatedMinutes: activities.defaultEstimatedMinutes,
				isFavorite: activities.isFavorite,
				archivedAt: activities.archivedAt
			})
			.from(activities)
			.leftJoin(categories, eq(activities.categoryId, categories.id))
			.where(eq(activities.userId, userId))
			.orderBy(asc(activities.name)),
		db
			.select({
				activityId: activitySessions.activityId,
				totalSeconds: sql<number>`coalesce(sum(greatest(0, floor(extract(epoch from (coalesce(${activitySessions.endAt}, now()) - ${activitySessions.startAt}))))), 0)::int`
			})
			.from(activitySessions)
			.where(and(eq(activitySessions.userId, userId), isNotNull(activitySessions.activityId)))
			.groupBy(activitySessions.activityId),
		db
			.select({
				activityId: activitySessions.activityId,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt,
				todoTitle: activityTodos.title
			})
			.from(activitySessions)
			.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
			.where(
				and(
					eq(activitySessions.userId, userId),
					isNotNull(activitySessions.activityId),
					or(
						isNull(activitySessions.endAt),
						and(lt(activitySessions.startAt, weekEndUtc), gte(activitySessions.endAt, weekStartUtc))
					)
				)
			),
		listOpenTodosByActivity(userId)
	]);

	const agg = new Map<
		string,
		{
			activeStart: string | null;
			activeTodoTitle: string | null;
			weekSec: number;
			totalSec: number;
		}
	>();

	for (const row of totalSessionRows) {
		if (!row.activityId) continue;
		agg.set(row.activityId, {
			activeStart: null,
			activeTodoTitle: null,
			weekSec: 0,
			totalSec: Number(row.totalSeconds) || 0
		});
	}

	for (const s of weekOrActiveSessions) {
		if (!s.activityId) continue;
		let entry = agg.get(s.activityId);
		if (!entry) {
			entry = { activeStart: null, activeTodoTitle: null, weekSec: 0, totalSec: 0 };
			agg.set(s.activityId, entry);
		}
		if (s.endAt === null) {
			entry.activeStart = s.startAt.toISOString();
			entry.activeTodoTitle = s.todoTitle ?? null;
		}
		entry.weekSec += clipSessionSecondsToRange(s, weekStartUtc, weekEndUtc, now);
	}

	const tagsByActivity = await listTagsForActivities(
		userId,
		actRows.map((a) => a.id)
	);

	return actRows.map((a) => {
		const aStats = agg.get(a.id);
		const openTodos = openTodosMap.get(a.id) ?? [];
		return {
			id: a.id,
			name: a.name,
			description: a.description,
			categoryId: a.categoryId,
			categoryName: a.categoryName,
			categoryColor: a.categoryColor ?? 'slate',
			focusLevel: a.focusLevel,
			defaultEstimatedMinutes: a.defaultEstimatedMinutes,
			isFavorite: a.isFavorite,
			archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
			activeSessionStartAt: aStats?.activeStart ?? null,
			activeTodoTitle: aStats?.activeTodoTitle ?? null,
			weekSeconds: aStats?.weekSec ?? 0,
			totalSeconds: aStats?.totalSec ?? 0,
			openTodoCount: openTodos.length,
			openTodos,
			tags: tagsByActivity.get(a.id) ?? []
		};
	});
}

export async function getActivityDetails(
	userId: string,
	activityId: string,
	timeZone: string
): Promise<ActivityDetailView | null> {
	const [act] = await db
		.select({
			id: activities.id,
			name: activities.name,
			description: activities.description,
			categoryId: activities.categoryId,
			categoryName: categories.name,
			categoryColor: categories.color,
			categoryIcon: categories.icon,
			focusLevel: activities.focusLevel,
			defaultEstimatedMinutes: activities.defaultEstimatedMinutes,
			isFavorite: activities.isFavorite,
			archivedAt: activities.archivedAt
		})
		.from(activities)
		.leftJoin(categories, eq(activities.categoryId, categories.id))
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);

	if (!act) return null;

	const now = new Date();
	const ninetyDaysAgoUtc = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

	const [aggregateRows, windowSessionRows, pageSessionRows, todos, tagsMap] = await Promise.all([
		db
			.select({
				totalCount: sql<number>`count(*)::int`,
				completedSeconds: sql<number>`coalesce(sum(greatest(0, floor(extract(epoch from (${activitySessions.endAt} - ${activitySessions.startAt}))))) filter (where ${activitySessions.endAt} is not null), 0)::double precision`
			})
			.from(activitySessions)
			.where(and(eq(activitySessions.activityId, activityId), eq(activitySessions.userId, userId))),
		db
			.select({
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt,
				todoId: activitySessions.todoId,
				todoTitle: activityTodos.title
			})
			.from(activitySessions)
			.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
			.where(
				and(
					eq(activitySessions.activityId, activityId),
					eq(activitySessions.userId, userId),
					or(isNull(activitySessions.endAt), gte(activitySessions.endAt, ninetyDaysAgoUtc))
				)
			),
		db
			.select({
				id: activitySessions.id,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt,
				todoId: activitySessions.todoId,
				todoTitle: activityTodos.title,
				notes: activitySessions.notes
			})
			.from(activitySessions)
			.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
			.where(and(eq(activitySessions.activityId, activityId), eq(activitySessions.userId, userId)))
			.orderBy(desc(activitySessions.startAt), desc(activitySessions.id))
			.limit(DEFAULT_ACTIVITY_SESSIONS_PAGE_SIZE),
		listTodosForActivity(userId, activityId),
		listTagsForActivities(userId, [activityId])
	]);

	const activeRow = windowSessionRows.find((s) => s.endAt === null);
	const agg = aggregateRows[0];
	const totalSessionCount = Number(agg?.totalCount ?? 0);
	const completedAllTimeSeconds = Math.round(Number(agg?.completedSeconds ?? 0));
	const activeElapsedSeconds = activeRow
		? Math.max(0, Math.floor((now.getTime() - activeRow.startAt.getTime()) / 1000))
		: 0;

	const stats = computeActivityDetailStats({
		sessions: windowSessionRows,
		timeZone,
		now,
		allTimeTotalSecondsOverride: completedAllTimeSeconds + activeElapsedSeconds
	});

	const ninetyDaysAgoMs = ninetyDaysAgoUtc.getTime();
	const recentCompletedDurations = windowSessionRows
		.filter((s) => s.endAt !== null && s.startAt.getTime() >= ninetyDaysAgoMs)
		.map((s) => Math.max(0, Math.floor((s.endAt!.getTime() - s.startAt.getTime()) / 1000)));
	const calibration = computeDurationCalibration({
		actualDurationsSeconds: recentCompletedDurations,
		estimatedMinutes: act.defaultEstimatedMinutes,
		minSamples: 3,
		minDeltaMinutes: 5,
		maxMinutes: 720
	});

	const mappedSessions: ActivitySessionRow[] = pageSessionRows.map((s) => {
		const end = s.endAt ?? now;
		return {
			id: s.id,
			startAt: s.startAt.toISOString(),
			endAt: s.endAt ? s.endAt.toISOString() : null,
			durationSeconds: Math.max(0, Math.floor((end.getTime() - s.startAt.getTime()) / 1000)),
			todoId: s.todoId,
			todoTitle: s.todoTitle ?? null,
			notes: s.notes
		};
	});

	return {
		id: act.id,
		name: act.name,
		description: act.description,
		categoryId: act.categoryId,
		categoryName: act.categoryName,
		categoryColor: act.categoryColor ?? 'slate',
		categoryIcon: act.categoryIcon ?? 'folder',
		focusLevel: act.focusLevel,
		defaultEstimatedMinutes: act.defaultEstimatedMinutes,
		isFavorite: act.isFavorite,
		archivedAt: act.archivedAt ? act.archivedAt.toISOString() : null,
		activeSessionStartAt: activeRow ? activeRow.startAt.toISOString() : null,
		activeTodoId: activeRow?.todoId ?? null,
		activeTodoTitle: activeRow?.todoTitle ?? null,
		stats,
		calibration,
		todos,
		tags: tagsMap.get(activityId) ?? [],
		sessions: mappedSessions,
		totalSessionCount,
		hasMoreSessions: totalSessionCount > mappedSessions.length
	};
}

export async function listActivitySessionsPage(
	userId: string,
	activityId: string,
	options?: { limit?: number; offset?: number }
): Promise<ActivitySessionsPage | null> {
	const [owned] = await db
		.select({ id: activities.id })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);

	if (!owned) return null;

	const limit = Math.max(
		1,
		Math.min(
			MAX_ACTIVITY_SESSIONS_PAGE_SIZE,
			Math.trunc(options?.limit ?? DEFAULT_ACTIVITY_SESSIONS_PAGE_SIZE)
		)
	);
	const offset = Math.max(0, Math.trunc(options?.offset ?? 0));
	const now = new Date();

	const [rows, countRows] = await Promise.all([
		db
			.select({
				id: activitySessions.id,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt,
				todoId: activitySessions.todoId,
				todoTitle: activityTodos.title,
				notes: activitySessions.notes
			})
			.from(activitySessions)
			.leftJoin(activityTodos, eq(activitySessions.todoId, activityTodos.id))
			.where(and(eq(activitySessions.activityId, activityId), eq(activitySessions.userId, userId)))
			.orderBy(desc(activitySessions.startAt), desc(activitySessions.id))
			.limit(limit)
			.offset(offset),
		db
			.select({ totalCount: sql<number>`count(*)::int` })
			.from(activitySessions)
			.where(and(eq(activitySessions.activityId, activityId), eq(activitySessions.userId, userId)))
	]);

	const totalCount = Number(countRows[0]?.totalCount ?? 0);
	const sessions: ActivitySessionRow[] = rows.map((s) => {
		const end = s.endAt ?? now;
		return {
			id: s.id,
			startAt: s.startAt.toISOString(),
			endAt: s.endAt ? s.endAt.toISOString() : null,
			durationSeconds: Math.max(0, Math.floor((end.getTime() - s.startAt.getTime()) / 1000)),
			todoId: s.todoId,
			todoTitle: s.todoTitle ?? null,
			notes: s.notes
		};
	});

	return {
		sessions,
		totalCount,
		hasMore: offset + sessions.length < totalCount
	};
}

async function resolveCategoryIdForUser(
	userId: string,
	categoryId: string | null | undefined,
	newCategoryName: string | null | undefined
): Promise<string | null> {
	if (newCategoryName && newCategoryName.trim().length > 0) {
		return getOrCreateCategory(userId, newCategoryName);
	}
	return verifyOwnedCategoryId(userId, categoryId);
}

export async function createActivity(
	userId: string,
	input: {
		name: string;
		description?: string | null;
		categoryId?: string | null;
		newCategoryName?: string | null;
		focusLevel?: FocusLevel;
		defaultEstimatedMinutes?: number | null;
		tagNames?: string[];
	}
): Promise<{ id: string }> {
	const [resolvedCategoryId, tagIds] = await Promise.all([
		resolveCategoryIdForUser(userId, input.categoryId, input.newCategoryName),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(activities)
			.values({
				userId,
				name: input.name.trim(),
				description: input.description?.trim() || null,
				categoryId: resolvedCategoryId,
				focusLevel: input.focusLevel ?? 'HIGH',
				defaultEstimatedMinutes: input.defaultEstimatedMinutes ?? null
			})
			.returning({ id: activities.id });

		if (tagIds.length > 0) {
			await tx
				.insert(activityTags)
				.values(tagIds.map((tagId) => ({ activityId: created.id, tagId })))
				.onConflictDoNothing();
		}

		return { id: created.id };
	});
}

export async function updateActivity(
	userId: string,
	activityId: string,
	input: {
		name: string;
		description?: string | null;
		categoryId?: string | null;
		newCategoryName?: string | null;
		focusLevel?: FocusLevel;
		defaultEstimatedMinutes?: number | null;
		tagNames?: string[];
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const [resolvedCategoryId, tagIds] = await Promise.all([
		resolveCategoryIdForUser(userId, input.categoryId, input.newCategoryName),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);

	return db.transaction(async (tx) => {
		const updated = await tx
			.update(activities)
			.set({
				name: input.name.trim(),
				description: input.description?.trim() || null,
				categoryId: resolvedCategoryId,
				focusLevel: input.focusLevel ?? 'HIGH',
				defaultEstimatedMinutes: input.defaultEstimatedMinutes ?? null
			})
			.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
			.returning({ id: activities.id });

		if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };

		if (input.tagNames !== undefined) {
			await tx.delete(activityTags).where(eq(activityTags.activityId, activityId));
			if (tagIds.length > 0) {
				await tx
					.insert(activityTags)
					.values(tagIds.map((tagId) => ({ activityId, tagId })))
					.onConflictDoNothing();
			}
		}

		return { ok: true };
	});
}

export async function getActivitySessionCalibrations(
	userId: string
): Promise<Map<string, { sampleCount: number; averageMinutes: number }>> {
	const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
	const durExpr = sql<number>`extract(epoch from (${activitySessions.endAt} - ${activitySessions.startAt}))`;
	const rows = await db
		.select({
			activityId: activitySessions.activityId,
			sampleCount: sql<number>`count(*)::int`,
			avgSeconds: sql<number>`avg(${durExpr})::double precision`
		})
		.from(activitySessions)
		.where(
			and(
				eq(activitySessions.userId, userId),
				isNotNull(activitySessions.activityId),
				isNotNull(activitySessions.endAt),
				gte(activitySessions.startAt, cutoff),
				sql`${durExpr} >= 60 AND ${durExpr} <= 43200`
			)
		)
		.groupBy(activitySessions.activityId);

	const map = new Map<string, { sampleCount: number; averageMinutes: number }>();
	for (const r of rows) {
		if (!r.activityId) continue;
		const sampleCount = Number(r.sampleCount) || 0;
		const avgSec = Number(r.avgSeconds) || 0;
		if (sampleCount > 0 && avgSec > 0) {
			map.set(r.activityId, {
				sampleCount,
				averageMinutes: Math.round((avgSec / 60) * 10) / 10
			});
		}
	}
	return map;
}

export async function updateActivityEstimate(
	userId: string,
	activityId: string,
	defaultEstimatedMinutes: number
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(activities)
		.set({ defaultEstimatedMinutes })
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.returning({ id: activities.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function toggleActivityFavorite(
	userId: string,
	activityId: string
): Promise<{ ok: true; isFavorite: boolean } | { ok: false; error: 'NOT_FOUND' }> {
	const [existing] = await db
		.select({ id: activities.id, isFavorite: activities.isFavorite })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);

	if (!existing) return { ok: false, error: 'NOT_FOUND' };

	const nextVal = !existing.isFavorite;
	await db
		.update(activities)
		.set({ isFavorite: nextVal })
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)));

	return { ok: true, isFavorite: nextVal };
}

export async function setActivityArchived(
	userId: string,
	activityId: string,
	archived: boolean
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(activities)
		.set({ archivedAt: archived ? new Date() : null })
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.returning({ id: activities.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };

	if (archived) {
		await stopActivitySession(userId, activityId);
	}

	return { ok: true };
}

export async function deleteActivity(
	userId: string,
	activityId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.returning({ id: activities.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
