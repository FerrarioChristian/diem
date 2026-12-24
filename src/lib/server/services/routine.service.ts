import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activeTimers,
	activities,
	activitySessions,
	categories,
	routineChecklistItems,
	routineCompletions,
	routineGroupMemberships,
	routineGroups,
	routines,
	routineTags,
	type FocusLevel,
	type RecurrenceType,
	type TimeSlot
} from '#lib/server/db/schema.js';
import { computeElapsedFromTimer } from './routine-timer.service.js';
import {
	computeSkipUntilDate,
	describeRecurrence,
	evaluateRoutine,
	normalizeTargetWeekdays,
	type RoutineStatus
} from '#lib/domain/recurrence.js';
import { getDayCycleOffsetMinutes } from '#lib/domain/day-cycle.js';
import {
	buildConsistencyHeatmap,
	type HeatmapCompletionInput,
	type HeatmapResult
} from '#lib/domain/heatmap.js';
import {
	addDays,
	diffDays,
	getMonthYear,
	startOfIsoWeek,
	startOfMonth,
	toLocalDateString
} from '#lib/utils/date.js';
import {
	getOrCreateRoutineGroup,
	listRoutineGroups,
	type RoutineGroupView
} from './routine-group.service.js';
import {
	listTags,
	listTagsForRoutines,
	resolveOrCreateTagIds,
	type TagRef
} from './tag.service.js';

export interface RoutineGroupRef {
	id: string;
	name: string;
	categoryId: string | null;
	defaultTimeSlot: TimeSlot;
	preferredTime: string | null;
}

export interface RoutineView {
	id: string;
	name: string;
	description: string | null;
	groups: RoutineGroupRef[];
	groupIds: string[];
	sessionGroup: string;
	explicitCategoryId: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	timeSlot: TimeSlot;
	preferredTime: string | null;
	allowOverlap: boolean;
	estimatedMinutes: number;
	recurrenceType: RecurrenceType;
	frequencyDays: number | null;
	targetDaysOfWeek: number[] | null;
	recurrenceLabel: string;
	activityId: string | null;
	activityName: string | null;
	lastCompletedAt: string | null;
	lastCompletedDate: string | null;
	postponedUntil: string | null;
	skippedUntil: string | null;
	pulledToDate: string | null;
	checklistItems: Array<{ id: string; label: string; sortOrder: number }>;
	tags: TagRef[];
	status: RoutineStatus;
	nextDueDate: string;
	daysOverdue: number;
	daysUntilDue: number;
	isDueOrOverdue: boolean;
	isPulledEarly: boolean;
}

export interface RoutineSessionSummary {
	groupId: string;
	sessionGroup: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	defaultTimeSlot: TimeSlot;
	preferredTime: string | null;
	totalTasks: number;
	dueTasks: number;
	totalEstimatedMinutesDue: number;
	dueRoutines: RoutineView[];
	upcomingSoonRoutines: RoutineView[];
}

export interface RoutineStatsView {
	totalRoutines: number;
	dueTodayCount: number;
	overdueCount: number;
	completedTodayCount: number;
	totalEstimatedMinutesDue: number;
	completedThisWeekCount: number;
	completedThisMonthCount: number;
	totalActualSecondsThisWeek: number;
	onTimeRatePercent: number;
	averageDurationMinutes: number | null;
	completionsPerGroupWeek: Array<{ group: string; count: number }>;
}

export interface RoutinesPageData {
	routines: RoutineView[];
	dueRoutines: RoutineView[];
	standaloneDueRoutines: RoutineView[];
	standaloneUpcomingSoonRoutines: RoutineView[];
	postponedRoutines: RoutineView[];
	groups: RoutineGroupView[];
	tags: TagRef[];
	sessionSummaries: RoutineSessionSummary[];
	existingGroups: string[];
	stats: RoutineStatsView;
	heatmapRawCompletions: HeatmapCompletionInput[];
	initialHeatmap: HeatmapResult;
	todayStr: string;
}

export function resolveRoutineCategoryId(params: {
	routineCategoryId: string | null;
	groups: Array<{ categoryId: string | null }>;
	activityCategoryId: string | null;
}): string | null {
	if (params.routineCategoryId) return params.routineCategoryId;
	const groupCat = params.groups.find((g) => g.categoryId !== null)?.categoryId;
	if (groupCat) return groupCat;
	return params.activityCategoryId ?? null;
}

export async function getRoutinesPageData(
	userId: string,
	timeZone: string,
	options?: { activeDateStr?: string; rolloverMinutes?: number; includeHistory?: boolean }
): Promise<RoutinesPageData> {
	const now = new Date();
	const todayStr = options?.activeDateStr ?? toLocalDateString(now, timeZone);
	const rolloverMinutes = options?.rolloverMinutes ?? 0;
	const includeHistory = options?.includeHistory ?? true;
	const weekStartStr = startOfIsoWeek(todayStr);
	const { year, month } = getMonthYear(todayStr);
	const monthStartStr = startOfMonth(year, month);
	const heatmapStartStr = addDays(startOfIsoWeek(todayStr), -26 * 7);

	const [groups, routineRows, allCompletions, categoryRows, userTags] = await Promise.all([
		listRoutineGroups(userId),
		db
			.select({
				id: routines.id,
				name: routines.name,
				description: routines.description,
				routineCategoryId: routines.categoryId,
				focusLevel: routines.focusLevel,
				timeSlot: routines.timeSlot,
				preferredTime: routines.preferredTime,
				allowOverlap: routines.allowOverlap,
				estimatedMinutes: routines.estimatedMinutes,
				recurrenceType: routines.recurrenceType,
				frequencyDays: routines.frequencyDays,
				targetDaysOfWeek: routines.targetDaysOfWeek,
				activityId: routines.activityId,
				activityName: activities.name,
				activityCategoryId: activities.categoryId,
				lastCompletedAt: routines.lastCompletedAt,
				lastCompletedDate: routines.lastCompletedDate,
				postponedUntil: routines.postponedUntil,
				skippedUntil: routines.skippedUntil,
				pulledToDate: routines.pulledToDate
			})
			.from(routines)
			.leftJoin(activities, eq(routines.activityId, activities.id))
			.where(and(eq(routines.userId, userId), isNull(routines.archivedAt)))
			.orderBy(asc(routines.name)),
		includeHistory
			? db
					.select({
						routineId: routineCompletions.routineId,
						completedDate: routineCompletions.completedDate,
						actualDurationSeconds: routineCompletions.actualDurationSeconds,
						onTime: routineCompletions.onTime
					})
					.from(routineCompletions)
					.where(eq(routineCompletions.userId, userId))
			: Promise.resolve([]),
		db
			.select({
				id: categories.id,
				name: categories.name,
				color: categories.color,
				icon: categories.icon
			})
			.from(categories)
			.where(eq(categories.userId, userId)),
		listTags(userId)
	]);

	const categoryMap = new Map(categoryRows.map((c) => [c.id, c]));
	const groupById = new Map(groups.map((g) => [g.id, g]));
	const groupOrderIndex = new Map(groups.map((g, idx) => [g.id, idx]));

	const routineIds = routineRows.map((r) => r.id);
	const [checklistRows, membershipRows, tagsByRoutine] =
		routineIds.length > 0
			? await Promise.all([
					db
						.select()
						.from(routineChecklistItems)
						.where(inArray(routineChecklistItems.routineId, routineIds))
						.orderBy(asc(routineChecklistItems.sortOrder)),
					db
						.select({
							routineId: routineGroupMemberships.routineId,
							groupId: routineGroupMemberships.groupId,
							sortOrder: routineGroupMemberships.sortOrder
						})
						.from(routineGroupMemberships)
						.where(inArray(routineGroupMemberships.routineId, routineIds))
						.orderBy(asc(routineGroupMemberships.sortOrder)),
					listTagsForRoutines(userId, routineIds)
				])
			: [[], [], new Map<string, TagRef[]>()];

	const checklistByRoutine = new Map<
		string,
		Array<{ id: string; label: string; sortOrder: number }>
	>();
	for (const item of checklistRows) {
		const list = checklistByRoutine.get(item.routineId) ?? [];
		list.push({ id: item.id, label: item.label, sortOrder: item.sortOrder });
		checklistByRoutine.set(item.routineId, list);
	}

	const groupsByRoutine = new Map<string, RoutineGroupRef[]>();
	for (const mem of membershipRows) {
		const g = groupById.get(mem.groupId);
		if (!g) continue;
		const list = groupsByRoutine.get(mem.routineId) ?? [];
		list.push({
			id: g.id,
			name: g.name,
			categoryId: g.categoryId,
			defaultTimeSlot: g.defaultTimeSlot,
			preferredTime: g.preferredTime
		});
		groupsByRoutine.set(mem.routineId, list);
	}
	for (const list of groupsByRoutine.values()) {
		list.sort((a, b) => (groupOrderIndex.get(a.id) ?? 999) - (groupOrderIndex.get(b.id) ?? 999));
	}

	const routineGroupNamesById = new Map<string, string[]>();
	const views: RoutineView[] = routineRows.map((r) => {
		const rGroups = groupsByRoutine.get(r.id) ?? [];
		routineGroupNamesById.set(
			r.id,
			rGroups.length > 0 ? rGroups.map((g) => g.name) : ['Standalone']
		);
		const ev = evaluateRoutine(r, todayStr);
		const resolvedCategoryId = resolveRoutineCategoryId({
			routineCategoryId: r.routineCategoryId,
			groups: rGroups,
			activityCategoryId: r.activityCategoryId
		});
		const cat = resolvedCategoryId ? categoryMap.get(resolvedCategoryId) : null;
		const inheritedSlot =
			rGroups.find((g) => g.defaultTimeSlot !== 'FLEXIBLE')?.defaultTimeSlot ?? 'FLEXIBLE';
		const effectiveTimeSlot = r.timeSlot !== 'FLEXIBLE' ? r.timeSlot : inheritedSlot;

		return {
			id: r.id,
			name: r.name,
			description: r.description,
			groups: rGroups,
			groupIds: rGroups.map((g) => g.id),
			sessionGroup: rGroups.length > 0 ? rGroups.map((g) => g.name).join(', ') : 'Standalone',
			explicitCategoryId: r.routineCategoryId,
			categoryId: resolvedCategoryId,
			categoryName: cat?.name ?? null,
			categoryColor: cat?.color ?? 'slate',
			categoryIcon: cat?.icon ?? 'folder',
			focusLevel: r.focusLevel,
			timeSlot: effectiveTimeSlot,
			preferredTime: r.preferredTime,
			allowOverlap: r.allowOverlap,
			estimatedMinutes: r.estimatedMinutes,
			recurrenceType: r.recurrenceType,
			frequencyDays: r.frequencyDays,
			targetDaysOfWeek: r.targetDaysOfWeek,
			recurrenceLabel: describeRecurrence(r),
			activityId: r.activityId,
			activityName: r.activityName,
			lastCompletedAt: r.lastCompletedAt ? r.lastCompletedAt.toISOString() : null,
			lastCompletedDate: r.lastCompletedDate,
			postponedUntil: r.postponedUntil,
			skippedUntil: r.skippedUntil,
			pulledToDate: r.pulledToDate,
			checklistItems: checklistByRoutine.get(r.id) ?? [],
			tags: tagsByRoutine.get(r.id) ?? [],
			status: ev.status,
			nextDueDate: ev.nextDueDate,
			daysOverdue: ev.daysOverdue,
			daysUntilDue: ev.daysUntilDue,
			isDueOrOverdue: ev.isDueOrOverdue,
			isPulledEarly: ev.isPulledEarly
		};
	});

	const compareRoutineByDayCycle = (a: RoutineView, b: RoutineView): number => {
		if (a.preferredTime && b.preferredTime) {
			const diff =
				getDayCycleOffsetMinutes(a.preferredTime, rolloverMinutes) -
				getDayCycleOffsetMinutes(b.preferredTime, rolloverMinutes);
			if (diff !== 0) return diff;
		} else if (a.preferredTime) {
			return -1;
		} else if (b.preferredTime) {
			return 1;
		}
		return a.name.localeCompare(b.name);
	};

	const dueRoutines = views.filter((r) => r.isDueOrOverdue).sort(compareRoutineByDayCycle);
	const postponedRoutines = views.filter((r) => r.status === 'POSTPONED');

	// Standalone (0 groups) routines
	const standaloneViews = views.filter((r) => r.groups.length === 0);
	const standaloneDueRoutines = standaloneViews
		.filter((r) => r.isDueOrOverdue)
		.sort(compareRoutineByDayCycle);
	const standaloneUpcomingSoonRoutines = standaloneViews
		.filter(
			(r) =>
				!r.isDueOrOverdue &&
				r.status !== 'COMPLETED_TODAY' &&
				r.daysUntilDue >= 1 &&
				r.daysUntilDue <= 3
		)
		.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.name.localeCompare(b.name));

	// Group views by each membership groupId (a routine can appear in multiple session groups!)
	const routinesByGroupId = new Map<string, RoutineView[]>();
	for (const r of views) {
		for (const gid of r.groupIds) {
			const list = routinesByGroupId.get(gid) ?? [];
			list.push(r);
			routinesByGroupId.set(gid, list);
		}
	}

	const sessionSummaries: RoutineSessionSummary[] = groups.map((g) => {
		const list = routinesByGroupId.get(g.id) ?? [];
		const due = list.filter((r) => r.isDueOrOverdue).sort(compareRoutineByDayCycle);
		const upcomingSoon = list
			.filter(
				(r) =>
					!r.isDueOrOverdue &&
					r.status !== 'COMPLETED_TODAY' &&
					r.daysUntilDue >= 1 &&
					r.daysUntilDue <= 3
			)
			.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.name.localeCompare(b.name));

		return {
			groupId: g.id,
			sessionGroup: g.name,
			categoryId: g.categoryId,
			categoryName: g.categoryName,
			categoryColor: g.categoryColor,
			categoryIcon: g.categoryIcon,
			defaultTimeSlot: g.defaultTimeSlot,
			preferredTime: g.preferredTime,
			totalTasks: list.length,
			dueTasks: due.length,
			totalEstimatedMinutesDue: due.reduce((sum, r) => sum + r.estimatedMinutes, 0),
			dueRoutines: due,
			upcomingSoonRoutines: upcomingSoon
		};
	});

	// Stats (counted per unique routine so multi-group routines are never double-counted)
	let dueTodayCount = 0;
	let overdueCount = 0;
	let completedTodayCount = 0;
	let totalEstimatedMinutesDue = 0;

	for (const r of views) {
		if (r.status === 'COMPLETED_TODAY') completedTodayCount++;
		if (r.status === 'OVERDUE') overdueCount++;
		if (r.isDueOrOverdue) {
			dueTodayCount++;
			totalEstimatedMinutesDue += r.estimatedMinutes;
		}
	}

	const routineEstMap = new Map(views.map((v) => [v.id, v.estimatedMinutes]));
	let completedThisWeekCount = 0;
	let completedThisMonthCount = 0;
	let totalActualSecondsThisWeek = 0;
	let onTimeTotal = 0;
	let durationSumSec = 0;
	let durationCount = 0;
	const groupWeekCounts = new Map<string, number>();
	const heatmapRawCompletions: HeatmapCompletionInput[] = [];

	for (const c of allCompletions) {
		if (c.onTime) onTimeTotal++;
		if (c.actualDurationSeconds !== null && c.actualDurationSeconds > 0) {
			durationSumSec += c.actualDurationSeconds;
			durationCount++;
		}
		if (c.completedDate >= weekStartStr && c.completedDate <= todayStr) {
			completedThisWeekCount++;
			const effSec =
				c.actualDurationSeconds && c.actualDurationSeconds > 0
					? c.actualDurationSeconds
					: (routineEstMap.get(c.routineId) ?? 0) * 60;
			totalActualSecondsThisWeek += effSec;
			const grpNames = routineGroupNamesById.get(c.routineId) ?? ['Standalone'];
			const primaryGrp = grpNames[0] ?? 'Standalone';
			groupWeekCounts.set(primaryGrp, (groupWeekCounts.get(primaryGrp) ?? 0) + 1);
		}
		if (c.completedDate >= monthStartStr && c.completedDate <= todayStr) {
			completedThisMonthCount++;
		}
		if (c.completedDate >= heatmapStartStr && c.completedDate <= todayStr) {
			heatmapRawCompletions.push({
				routineId: c.routineId,
				completedDate: c.completedDate
			});
		}
	}

	const onTimeRatePercent =
		allCompletions.length > 0 ? Math.round((onTimeTotal / allCompletions.length) * 1000) / 10 : 100;

	const averageDurationMinutes =
		durationCount > 0 ? Math.round((durationSumSec / durationCount / 60) * 10) / 10 : null;

	const initialHeatmap: HeatmapResult = includeHistory
		? buildConsistencyHeatmap({
				completions: heatmapRawCompletions,
				todayStr,
				weeks: 26,
				routineId: null
			})
		: {
				startDate: todayStr,
				endDate: todayStr,
				weeks: [],
				countsByDate: {},
				stats: {
					currentStreak: 0,
					longestStreak: 0,
					totalCompletions: 0,
					activeDays: 0
				}
			};

	return {
		routines: views,
		dueRoutines,
		standaloneDueRoutines,
		standaloneUpcomingSoonRoutines,
		postponedRoutines,
		groups,
		tags: userTags,
		sessionSummaries,
		existingGroups: groups.map((g) => g.name),
		stats: {
			totalRoutines: views.length,
			dueTodayCount,
			overdueCount,
			completedTodayCount,
			totalEstimatedMinutesDue,
			completedThisWeekCount,
			completedThisMonthCount,
			totalActualSecondsThisWeek,
			onTimeRatePercent,
			averageDurationMinutes,
			completionsPerGroupWeek: Array.from(groupWeekCounts.entries())
				.map(([group, count]) => ({ group, count }))
				.sort((a, b) => b.count - a.count)
		},
		heatmapRawCompletions,
		initialHeatmap,
		todayStr
	};
}

async function verifyOwnedActivityId(
	userId: string,
	activityId: string | null | undefined
): Promise<string | null> {
	if (!activityId) return null;
	const [owned] = await db
		.select({ id: activities.id })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);
	return owned ? owned.id : null;
}

async function verifyOwnedCategoryId(
	userId: string,
	categoryId: string | null | undefined
): Promise<string | null> {
	if (!categoryId) return null;
	const [owned] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
		.limit(1);
	return owned ? owned.id : null;
}

async function resolveGroupIdsForUser(
	userId: string,
	input: {
		groupIds?: string[] | null;
		newGroupName?: string | null;
		categoryId?: string | null;
	}
): Promise<string[]> {
	const rawIds = [...new Set((input.groupIds ?? []).filter(Boolean))];
	const verifiedIds: string[] = [];

	if (rawIds.length > 0) {
		const owned = await db
			.select({ id: routineGroups.id })
			.from(routineGroups)
			.where(and(eq(routineGroups.userId, userId), inArray(routineGroups.id, rawIds)));
		const ownedSet = new Set(owned.map((g) => g.id));
		for (const id of rawIds) {
			if (ownedSet.has(id)) verifiedIds.push(id);
		}
	}

	if (input.newGroupName && input.newGroupName.trim().length > 0) {
		const createdId = await getOrCreateRoutineGroup(userId, input.newGroupName, {
			categoryId: input.categoryId ?? null
		});
		if (!verifiedIds.includes(createdId)) {
			verifiedIds.push(createdId);
		}
	}

	return verifiedIds;
}

export interface RoutineUpsertInput {
	name: string;
	description?: string | null;
	groupIds?: string[] | null;
	newGroupName?: string | null;
	categoryId?: string | null;
	focusLevel?: FocusLevel;
	timeSlot?: TimeSlot;
	preferredTime?: string | null;
	estimatedMinutes: number;
	recurrenceType: RecurrenceType;
	frequencyDays?: number | null;
	targetDaysOfWeek?: number[] | null;
	activityId?: string | null;
	checklistItems: string[];
	tagNames?: string[];
}

export async function createRoutine(
	userId: string,
	input: RoutineUpsertInput
): Promise<{ id: string }> {
	const [safeCategoryId, safeActivityId, tagIds] = await Promise.all([
		verifyOwnedCategoryId(userId, input.categoryId),
		verifyOwnedActivityId(userId, input.activityId),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);
	const resolvedGroupIds = await resolveGroupIdsForUser(userId, {
		groupIds: input.groupIds,
		newGroupName: input.newGroupName,
		categoryId: safeCategoryId
	});

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(routines)
			.values({
				userId,
				categoryId: safeCategoryId,
				activityId: safeActivityId,
				name: input.name.trim(),
				description: input.description?.trim() || null,
				focusLevel: input.focusLevel ?? 'LOW',
				timeSlot: input.timeSlot ?? 'FLEXIBLE',
				preferredTime: input.preferredTime?.trim() || null,
				estimatedMinutes: input.estimatedMinutes,
				recurrenceType: input.recurrenceType,
				frequencyDays: input.recurrenceType === 'DAYS_INTERVAL' ? (input.frequencyDays ?? 7) : null,
				targetDaysOfWeek:
					input.recurrenceType === 'WEEKLY_DAYS'
						? normalizeTargetWeekdays(input.targetDaysOfWeek)
						: null
			})
			.returning({ id: routines.id });

		if (resolvedGroupIds.length > 0) {
			await tx.insert(routineGroupMemberships).values(
				resolvedGroupIds.map((gid, idx) => ({
					routineId: created.id,
					groupId: gid,
					sortOrder: idx
				}))
			);
		}

		if (tagIds.length > 0) {
			await tx
				.insert(routineTags)
				.values(tagIds.map((tagId) => ({ routineId: created.id, tagId })))
				.onConflictDoNothing();
		}

		const cleanItems = input.checklistItems.map((s) => s.trim()).filter(Boolean);
		if (cleanItems.length > 0) {
			await tx.insert(routineChecklistItems).values(
				cleanItems.map((label, idx) => ({
					routineId: created.id,
					label,
					sortOrder: idx
				}))
			);
		}

		return { id: created.id };
	});
}

export async function updateRoutine(
	userId: string,
	routineId: string,
	input: RoutineUpsertInput
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const [safeCategoryId, safeActivityId, tagIds] = await Promise.all([
		verifyOwnedCategoryId(userId, input.categoryId),
		verifyOwnedActivityId(userId, input.activityId),
		resolveOrCreateTagIds(userId, input.tagNames ?? [])
	]);
	const resolvedGroupIds = await resolveGroupIdsForUser(userId, {
		groupIds: input.groupIds,
		newGroupName: input.newGroupName,
		categoryId: safeCategoryId
	});

	return db.transaction(async (tx) => {
		const updated = await tx
			.update(routines)
			.set({
				categoryId: safeCategoryId,
				activityId: safeActivityId,
				name: input.name.trim(),
				description: input.description?.trim() || null,
				focusLevel: input.focusLevel ?? 'LOW',
				timeSlot: input.timeSlot ?? 'FLEXIBLE',
				preferredTime: input.preferredTime?.trim() || null,
				estimatedMinutes: input.estimatedMinutes,
				recurrenceType: input.recurrenceType,
				frequencyDays: input.recurrenceType === 'DAYS_INTERVAL' ? (input.frequencyDays ?? 7) : null,
				targetDaysOfWeek:
					input.recurrenceType === 'WEEKLY_DAYS'
						? normalizeTargetWeekdays(input.targetDaysOfWeek)
						: null
			})
			.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
			.returning({ id: routines.id });

		if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };

		await tx
			.delete(routineGroupMemberships)
			.where(eq(routineGroupMemberships.routineId, routineId));

		if (resolvedGroupIds.length > 0) {
			await tx.insert(routineGroupMemberships).values(
				resolvedGroupIds.map((gid, idx) => ({
					routineId,
					groupId: gid,
					sortOrder: idx
				}))
			);
		}

		if (input.tagNames !== undefined) {
			await tx.delete(routineTags).where(eq(routineTags.routineId, routineId));
			if (tagIds.length > 0) {
				await tx
					.insert(routineTags)
					.values(tagIds.map((tagId) => ({ routineId, tagId })))
					.onConflictDoNothing();
			}
		}

		await tx.delete(routineChecklistItems).where(eq(routineChecklistItems.routineId, routineId));

		const cleanItems = input.checklistItems.map((s) => s.trim()).filter(Boolean);
		if (cleanItems.length > 0) {
			await tx.insert(routineChecklistItems).values(
				cleanItems.map((label, idx) => ({
					routineId,
					label,
					sortOrder: idx
				}))
			);
		}

		return { ok: true };
	});
}

export async function updateRoutineEstimate(
	userId: string,
	routineId: string,
	estimatedMinutes: number
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({ estimatedMinutes })
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function postponeRoutine(
	userId: string,
	routineId: string,
	untilDate: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			postponedUntil: untilDate,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function skipRoutineOccurrence(
	userId: string,
	routineId: string,
	timeZone: string,
	activeDateStr?: string
): Promise<{ ok: true; skippedUntil: string } | { ok: false; error: 'NOT_FOUND' }> {
	const [routine] = await db
		.select({
			id: routines.id,
			recurrenceType: routines.recurrenceType,
			frequencyDays: routines.frequencyDays,
			targetDaysOfWeek: routines.targetDaysOfWeek
		})
		.from(routines)
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.limit(1);

	if (!routine) return { ok: false, error: 'NOT_FOUND' };

	const todayStr = activeDateStr ?? toLocalDateString(new Date(), timeZone);
	const skippedUntil = computeSkipUntilDate(routine, todayStr);

	await db
		.update(routines)
		.set({
			skippedUntil,
			postponedUntil: null,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)));

	return { ok: true, skippedUntil };
}

export async function pullRoutineToToday(
	userId: string,
	routineId: string,
	timeZone: string,
	activeDateStr?: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const todayStr = activeDateStr ?? toLocalDateString(new Date(), timeZone);
	return pullRoutineToDate(userId, routineId, todayStr);
}

export async function pullRoutineToDate(
	userId: string,
	routineId: string,
	targetDateStr: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			pulledToDate: targetDateStr,
			postponedUntil: null,
			skippedUntil: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function updateRoutinePreferredTime(
	userId: string,
	routineId: string,
	preferredTime: string | null
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({ preferredTime: preferredTime?.trim() || null })
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function clearRoutineScheduleOverride(
	userId: string,
	routineId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const updated = await db
		.update(routines)
		.set({
			postponedUntil: null,
			skippedUntil: null,
			pulledToDate: null
		})
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export interface RoutineCompletionDetailRow {
	id: string;
	completedAt: string;
	completedDate: string;
	actualDurationSeconds: number | null;
	onTime: boolean;
	notes: string | null;
	linkedActivitySessionId: string | null;
}

export interface RoutineDetailView {
	routine: RoutineView;
	completions: RoutineCompletionDetailRow[];
	stats: {
		totalCompletions: number;
		onTimeRatePercent: number;
		averageDurationMinutes: number | null;
		currentStreak: number;
		longestStreak: number;
		lastCompletedDaysAgo: number | null;
	};
	todayStr: string;
}

export async function getRoutineDetails(
	userId: string,
	routineId: string,
	timeZone: string,
	activeDateStr?: string
): Promise<RoutineDetailView | null> {
	const todayStr = activeDateStr ?? toLocalDateString(new Date(), timeZone);

	const [row] = await db
		.select({
			id: routines.id,
			name: routines.name,
			description: routines.description,
			routineCategoryId: routines.categoryId,
			focusLevel: routines.focusLevel,
			timeSlot: routines.timeSlot,
			preferredTime: routines.preferredTime,
			allowOverlap: routines.allowOverlap,
			estimatedMinutes: routines.estimatedMinutes,
			recurrenceType: routines.recurrenceType,
			frequencyDays: routines.frequencyDays,
			targetDaysOfWeek: routines.targetDaysOfWeek,
			activityId: routines.activityId,
			activityName: activities.name,
			activityCategoryId: activities.categoryId,
			lastCompletedAt: routines.lastCompletedAt,
			lastCompletedDate: routines.lastCompletedDate,
			postponedUntil: routines.postponedUntil,
			skippedUntil: routines.skippedUntil,
			pulledToDate: routines.pulledToDate
		})
		.from(routines)
		.leftJoin(activities, eq(routines.activityId, activities.id))
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.limit(1);

	if (!row) return null;

	const heatmapStartDate = addDays(startOfIsoWeek(todayStr), -25 * 7);

	const [groupRows, checklistRows, completionRows, aggregateRows, heatmapRows, tagsMap] =
		await Promise.all([
			db
				.select({
					id: routineGroups.id,
					name: routineGroups.name,
					categoryId: routineGroups.categoryId,
					defaultTimeSlot: routineGroups.defaultTimeSlot,
					preferredTime: routineGroups.preferredTime
				})
				.from(routineGroupMemberships)
				.innerJoin(routineGroups, eq(routineGroupMemberships.groupId, routineGroups.id))
				.where(
					and(eq(routineGroupMemberships.routineId, routineId), eq(routineGroups.userId, userId))
				)
				.orderBy(asc(routineGroups.sortOrder), asc(routineGroups.name)),
			db
				.select()
				.from(routineChecklistItems)
				.where(eq(routineChecklistItems.routineId, routineId))
				.orderBy(asc(routineChecklistItems.sortOrder)),
			db
				.select()
				.from(routineCompletions)
				.where(
					and(eq(routineCompletions.routineId, routineId), eq(routineCompletions.userId, userId))
				)
				.orderBy(desc(routineCompletions.completedAt))
				.limit(60),
			db
				.select({
					totalCompletions: sql<number>`count(*)::int`,
					onTimeCount: sql<number>`count(*) filter (where ${routineCompletions.onTime} = true)::int`,
					durSum: sql<number>`coalesce(sum(${routineCompletions.actualDurationSeconds}) filter (where ${routineCompletions.actualDurationSeconds} > 0), 0)::double precision`,
					durCount: sql<number>`count(*) filter (where ${routineCompletions.actualDurationSeconds} > 0)::int`
				})
				.from(routineCompletions)
				.where(
					and(eq(routineCompletions.routineId, routineId), eq(routineCompletions.userId, userId))
				),
			db
				.select({
					routineId: routineCompletions.routineId,
					completedDate: routineCompletions.completedDate
				})
				.from(routineCompletions)
				.where(
					and(
						eq(routineCompletions.routineId, routineId),
						eq(routineCompletions.userId, userId),
						gte(routineCompletions.completedDate, heatmapStartDate)
					)
				),
			listTagsForRoutines(userId, [routineId])
		]);

	const resolvedCategoryId = resolveRoutineCategoryId({
		routineCategoryId: row.routineCategoryId,
		groups: groupRows,
		activityCategoryId: row.activityCategoryId
	});

	const catRow = resolvedCategoryId
		? await db
				.select({
					id: categories.id,
					name: categories.name,
					color: categories.color,
					icon: categories.icon
				})
				.from(categories)
				.where(and(eq(categories.id, resolvedCategoryId), eq(categories.userId, userId)))
				.limit(1)
				.then((r) => r[0] ?? null)
		: null;

	const ev = evaluateRoutine(row, todayStr);
	const inheritedSlot =
		groupRows.find((g) => g.defaultTimeSlot !== 'FLEXIBLE')?.defaultTimeSlot ?? 'FLEXIBLE';
	const effectiveTimeSlot = row.timeSlot !== 'FLEXIBLE' ? row.timeSlot : inheritedSlot;

	const routineView: RoutineView = {
		id: row.id,
		name: row.name,
		description: row.description,
		groups: groupRows,
		groupIds: groupRows.map((g) => g.id),
		sessionGroup: groupRows.length > 0 ? groupRows.map((g) => g.name).join(', ') : 'Standalone',
		explicitCategoryId: row.routineCategoryId,
		categoryId: resolvedCategoryId,
		categoryName: catRow?.name ?? null,
		categoryColor: catRow?.color ?? 'slate',
		categoryIcon: catRow?.icon ?? 'folder',
		focusLevel: row.focusLevel,
		timeSlot: effectiveTimeSlot,
		preferredTime: row.preferredTime,
		allowOverlap: row.allowOverlap,
		estimatedMinutes: row.estimatedMinutes,
		recurrenceType: row.recurrenceType,
		frequencyDays: row.frequencyDays,
		targetDaysOfWeek: row.targetDaysOfWeek,
		recurrenceLabel: describeRecurrence(row),
		activityId: row.activityId,
		activityName: row.activityName,
		lastCompletedAt: row.lastCompletedAt ? row.lastCompletedAt.toISOString() : null,
		lastCompletedDate: row.lastCompletedDate,
		postponedUntil: row.postponedUntil,
		skippedUntil: row.skippedUntil,
		pulledToDate: row.pulledToDate,
		checklistItems: checklistRows.map((c) => ({
			id: c.id,
			label: c.label,
			sortOrder: c.sortOrder
		})),
		tags: tagsMap.get(routineId) ?? [],
		status: ev.status,
		nextDueDate: ev.nextDueDate,
		daysOverdue: ev.daysOverdue,
		daysUntilDue: ev.daysUntilDue,
		isDueOrOverdue: ev.isDueOrOverdue,
		isPulledEarly: ev.isPulledEarly
	};

	const agg = aggregateRows[0];
	const totalCompletions = Number(agg?.totalCompletions ?? 0);
	const onTimeCount = Number(agg?.onTimeCount ?? 0);
	const durSum = Number(agg?.durSum ?? 0);
	const durCount = Number(agg?.durCount ?? 0);

	const hm = buildConsistencyHeatmap({
		completions: heatmapRows,
		todayStr,
		weeks: 26,
		routineId
	});

	const lastCompletedDaysAgo = row.lastCompletedDate
		? Math.max(0, diffDays(row.lastCompletedDate, todayStr))
		: null;

	return {
		routine: routineView,
		completions: completionRows.map((c) => ({
			id: c.id,
			completedAt: c.completedAt.toISOString(),
			completedDate: c.completedDate,
			actualDurationSeconds: c.actualDurationSeconds,
			onTime: c.onTime,
			notes: c.notes,
			linkedActivitySessionId: c.linkedActivitySessionId
		})),
		stats: {
			totalCompletions,
			onTimeRatePercent:
				totalCompletions > 0 ? Math.round((onTimeCount / totalCompletions) * 1000) / 10 : 100,
			averageDurationMinutes: durCount > 0 ? Math.round((durSum / durCount / 60) * 10) / 10 : null,
			currentStreak: hm.stats.currentStreak,
			longestStreak: hm.stats.longestStreak,
			lastCompletedDaysAgo
		},
		todayStr
	};
}

export async function deleteRoutine(
	userId: string,
	routineId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(routines)
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.returning({ id: routines.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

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

export async function getRoutinesAndCompletionsForCalendar(
	userId: string,
	rangeStart: string,
	rangeEnd: string
) {
	const [userRoutines, memberships, completions, categoryRows] = await Promise.all([
		db
			.select({
				id: routines.id,
				name: routines.name,
				estimatedMinutes: routines.estimatedMinutes,
				preferredTime: routines.preferredTime,
				focusLevel: routines.focusLevel,
				routineCategoryId: routines.categoryId,
				activityCategoryId: activities.categoryId,
				recurrenceType: routines.recurrenceType,
				frequencyDays: routines.frequencyDays,
				targetDaysOfWeek: routines.targetDaysOfWeek,
				lastCompletedDate: routines.lastCompletedDate,
				postponedUntil: routines.postponedUntil,
				skippedUntil: routines.skippedUntil,
				pulledToDate: routines.pulledToDate
			})
			.from(routines)
			.leftJoin(activities, eq(routines.activityId, activities.id))
			.where(and(eq(routines.userId, userId), isNull(routines.archivedAt)))
			.orderBy(asc(routines.name)),
		db
			.select({
				routineId: routineGroupMemberships.routineId,
				groupId: routineGroups.id,
				groupName: routineGroups.name,
				groupCategoryId: routineGroups.categoryId
			})
			.from(routineGroupMemberships)
			.innerJoin(routineGroups, eq(routineGroupMemberships.groupId, routineGroups.id))
			.where(eq(routineGroups.userId, userId))
			.orderBy(asc(routineGroups.sortOrder), asc(routineGroups.name)),
		db
			.select({
				routineId: routineCompletions.routineId,
				completedDate: routineCompletions.completedDate,
				actualDurationSeconds: routineCompletions.actualDurationSeconds,
				onTime: routineCompletions.onTime
			})
			.from(routineCompletions)
			.where(
				and(
					eq(routineCompletions.userId, userId),
					gte(routineCompletions.completedDate, rangeStart),
					lte(routineCompletions.completedDate, rangeEnd)
				)
			),
		db
			.select({ id: categories.id, name: categories.name, icon: categories.icon })
			.from(categories)
			.where(eq(categories.userId, userId))
	]);

	const catMap = new Map(categoryRows.map((c) => [c.id, c]));
	const groupNamesByRoutine = new Map<string, string[]>();
	const groupCatsByRoutine = new Map<string, Array<{ categoryId: string | null }>>();
	for (const m of memberships) {
		const list = groupNamesByRoutine.get(m.routineId) ?? [];
		list.push(m.groupName);
		groupNamesByRoutine.set(m.routineId, list);
		const catList = groupCatsByRoutine.get(m.routineId) ?? [];
		catList.push({ categoryId: m.groupCategoryId });
		groupCatsByRoutine.set(m.routineId, catList);
	}

	return {
		routines: userRoutines.map((r) => {
			const gNames = groupNamesByRoutine.get(r.id) ?? [];
			const resolvedCatId = resolveRoutineCategoryId({
				routineCategoryId: r.routineCategoryId,
				groups: groupCatsByRoutine.get(r.id) ?? [],
				activityCategoryId: r.activityCategoryId
			});
			const cat = resolvedCatId ? catMap.get(resolvedCatId) : undefined;
			return {
				id: r.id,
				name: r.name,
				estimatedMinutes: r.estimatedMinutes,
				preferredTime: r.preferredTime,
				focusLevel: r.focusLevel,
				categoryId: resolvedCatId,
				categoryName: cat?.name ?? null,
				categoryIcon: cat?.icon ?? 'folder',
				recurrenceType: r.recurrenceType,
				frequencyDays: r.frequencyDays,
				targetDaysOfWeek: r.targetDaysOfWeek,
				lastCompletedDate: r.lastCompletedDate,
				postponedUntil: r.postponedUntil,
				skippedUntil: r.skippedUntil,
				pulledToDate: r.pulledToDate,
				sessionGroup: gNames.length > 0 ? gNames.join(', ') : 'Standalone'
			};
		}),
		completions: completions.filter((c) => c.completedDate <= rangeEnd)
	};
}
