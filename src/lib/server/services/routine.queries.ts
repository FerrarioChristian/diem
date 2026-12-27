import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	categories,
	routineChecklistItems,
	routineCompletions,
	routineGroupMemberships,
	routineGroups,
	routines
} from '#lib/server/db/schema.js';
import { computeDurationCalibrationFromSummary } from '#lib/domain/calibration.js';
import { describeRecurrence, evaluateRoutine } from '#lib/domain/recurrence.js';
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
import { listRoutineGroups } from './routine-group.service.js';
import { listTags, listTagsForRoutines, type TagRef } from './tag.service.js';
import {
	resolveRoutineCategoryId,
	type RoutineCompletionDetailRow,
	type RoutineCompletionsPage,
	type RoutineDetailView,
	type RoutineGroupRef,
	type RoutineSessionSummary,
	type RoutinesPageData,
	type RoutineView
} from './routine.types.js';

export const ROUTINE_HISTORY_WINDOW_DAYS = 365;
export const DEFAULT_ROUTINE_COMPLETIONS_PAGE_SIZE = 30;
const MAX_ROUTINE_COMPLETIONS_PAGE_SIZE = 100;

export async function getRoutinesPageData(
	userId: string,
	timeZone: string,
	options?: {
		activeDateStr?: string;
		rolloverMinutes?: number;
		includeHistory?: boolean;
		includeArchived?: boolean;
	}
): Promise<RoutinesPageData> {
	const now = new Date();
	const todayStr = options?.activeDateStr ?? toLocalDateString(now, timeZone);
	const rolloverMinutes = options?.rolloverMinutes ?? 0;
	const includeHistory = options?.includeHistory ?? true;
	const includeArchived = options?.includeArchived ?? false;
	const weekStartStr = startOfIsoWeek(todayStr);
	const { year, month } = getMonthYear(todayStr);
	const monthStartStr = startOfMonth(year, month);
	const heatmapStartStr = addDays(startOfIsoWeek(todayStr), -26 * 7);
	const historyStartStr = addDays(todayStr, -ROUTINE_HISTORY_WINDOW_DAYS);

	const [groups, routineRows, recentCompletions, completionAggRows, categoryRows, userTags] =
		await Promise.all([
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
					targetDayOfMonth: routines.targetDayOfMonth,
					activityId: routines.activityId,
					activityName: activities.name,
					activityCategoryId: activities.categoryId,
					lastCompletedAt: routines.lastCompletedAt,
					lastCompletedDate: routines.lastCompletedDate,
					postponedUntil: routines.postponedUntil,
					skippedUntil: routines.skippedUntil,
					pulledToDate: routines.pulledToDate,
					archivedAt: routines.archivedAt
				})
				.from(routines)
				.leftJoin(activities, eq(routines.activityId, activities.id))
				.where(
					includeArchived
						? eq(routines.userId, userId)
						: and(eq(routines.userId, userId), isNull(routines.archivedAt))
				)
				.orderBy(asc(routines.name)),
			includeHistory
				? db
						.select({
							routineId: routineCompletions.routineId,
							completedDate: routineCompletions.completedDate,
							actualDurationSeconds: routineCompletions.actualDurationSeconds
						})
						.from(routineCompletions)
						.where(
							and(
								eq(routineCompletions.userId, userId),
								gte(routineCompletions.completedDate, historyStartStr),
								lte(routineCompletions.completedDate, todayStr)
							)
						)
				: Promise.resolve([]),
			includeHistory
				? db
						.select({
							totalCompletions: sql<number>`count(*)::int`,
							onTimeTotal: sql<number>`count(*) filter (where ${routineCompletions.onTime} = true)::int`,
							durationSumSec: sql<number>`coalesce(sum(${routineCompletions.actualDurationSeconds}) filter (where ${routineCompletions.actualDurationSeconds} > 0), 0)::double precision`,
							durationCount: sql<number>`count(*) filter (where ${routineCompletions.actualDurationSeconds} > 0)::int`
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
				.where(eq(categories.userId, userId))
				.orderBy(asc(categories.name)),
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
	const allViews: RoutineView[] = routineRows.map((r) => {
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
			targetDayOfMonth: r.targetDayOfMonth,
			recurrenceLabel: describeRecurrence(r),
			activityId: r.activityId,
			activityName: r.activityName,
			lastCompletedAt: r.lastCompletedAt ? r.lastCompletedAt.toISOString() : null,
			lastCompletedDate: r.lastCompletedDate,
			postponedUntil: r.postponedUntil,
			skippedUntil: r.skippedUntil,
			pulledToDate: r.pulledToDate,
			archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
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

	const views = allViews.filter((r) => r.archivedAt === null);
	const archivedRoutines = allViews.filter((r) => r.archivedAt !== null);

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

	const routineEstMap = new Map(allViews.map((v) => [v.id, v.estimatedMinutes]));
	let completedThisWeekCount = 0;
	let completedThisMonthCount = 0;
	let totalActualSecondsThisWeek = 0;
	const groupWeekCounts = new Map<string, number>();
	const heatmapRawCompletions: HeatmapCompletionInput[] = [];

	for (const c of recentCompletions) {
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

	const aggRow = completionAggRows[0];
	const allTimeTotalCompletions = Number(aggRow?.totalCompletions ?? 0);
	const onTimeTotal = Number(aggRow?.onTimeTotal ?? 0);
	const durationSumSec = Number(aggRow?.durationSumSec ?? 0);
	const durationCount = Number(aggRow?.durationCount ?? 0);

	const onTimeRatePercent =
		allTimeTotalCompletions > 0
			? Math.round((onTimeTotal / allTimeTotalCompletions) * 1000) / 10
			: 100;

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
		archivedRoutines,
		dueRoutines,
		standaloneDueRoutines,
		standaloneUpcomingSoonRoutines,
		postponedRoutines,
		groups,
		categories: categoryRows.map((c) => ({ id: c.id, name: c.name, color: c.color })),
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
			targetDayOfMonth: routines.targetDayOfMonth,
			activityId: routines.activityId,
			activityName: activities.name,
			activityCategoryId: activities.categoryId,
			lastCompletedAt: routines.lastCompletedAt,
			lastCompletedDate: routines.lastCompletedDate,
			postponedUntil: routines.postponedUntil,
			skippedUntil: routines.skippedUntil,
			pulledToDate: routines.pulledToDate,
			archivedAt: routines.archivedAt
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
				.orderBy(desc(routineCompletions.completedAt), desc(routineCompletions.id))
				.limit(DEFAULT_ROUTINE_COMPLETIONS_PAGE_SIZE),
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
		targetDayOfMonth: row.targetDayOfMonth,
		recurrenceLabel: describeRecurrence(row),
		activityId: row.activityId,
		activityName: row.activityName,
		lastCompletedAt: row.lastCompletedAt ? row.lastCompletedAt.toISOString() : null,
		lastCompletedDate: row.lastCompletedDate,
		postponedUntil: row.postponedUntil,
		skippedUntil: row.skippedUntil,
		pulledToDate: row.pulledToDate,
		archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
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

	const averageDurationMinutes =
		durCount > 0 ? Math.round((durSum / durCount / 60) * 10) / 10 : null;
	const calibration = computeDurationCalibrationFromSummary({
		sampleCount: durCount,
		averageMinutes: averageDurationMinutes,
		estimatedMinutes: row.estimatedMinutes,
		minSamples: 2,
		minDeltaMinutes: 1,
		maxMinutes: 360
	});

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
		hasMoreCompletions: totalCompletions > completionRows.length,
		heatmapCompletions: heatmapRows,
		stats: {
			totalCompletions,
			onTimeRatePercent:
				totalCompletions > 0 ? Math.round((onTimeCount / totalCompletions) * 1000) / 10 : 100,
			averageDurationMinutes,
			calibration,
			currentStreak: hm.stats.currentStreak,
			longestStreak: hm.stats.longestStreak,
			lastCompletedDaysAgo
		},
		todayStr
	};
}

export async function listRoutineCompletionsPage(
	userId: string,
	routineId: string,
	options?: { limit?: number; offset?: number }
): Promise<RoutineCompletionsPage | null> {
	const [owned] = await db
		.select({ id: routines.id })
		.from(routines)
		.where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
		.limit(1);

	if (!owned) return null;

	const limit = Math.max(
		1,
		Math.min(
			MAX_ROUTINE_COMPLETIONS_PAGE_SIZE,
			Math.trunc(options?.limit ?? DEFAULT_ROUTINE_COMPLETIONS_PAGE_SIZE)
		)
	);
	const offset = Math.max(0, Math.trunc(options?.offset ?? 0));

	const [rows, countRows] = await Promise.all([
		db
			.select()
			.from(routineCompletions)
			.where(
				and(eq(routineCompletions.routineId, routineId), eq(routineCompletions.userId, userId))
			)
			.orderBy(desc(routineCompletions.completedAt), desc(routineCompletions.id))
			.limit(limit)
			.offset(offset),
		db
			.select({ totalCount: sql<number>`count(*)::int` })
			.from(routineCompletions)
			.where(
				and(eq(routineCompletions.routineId, routineId), eq(routineCompletions.userId, userId))
			)
	]);

	const totalCount = Number(countRows[0]?.totalCount ?? 0);
	const completions: RoutineCompletionDetailRow[] = rows.map((c) => ({
		id: c.id,
		completedAt: c.completedAt.toISOString(),
		completedDate: c.completedDate,
		actualDurationSeconds: c.actualDurationSeconds,
		onTime: c.onTime,
		notes: c.notes,
		linkedActivitySessionId: c.linkedActivitySessionId
	}));

	return {
		completions,
		totalCount,
		hasMore: offset + completions.length < totalCount
	};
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
				targetDayOfMonth: routines.targetDayOfMonth,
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
