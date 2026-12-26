import { and, asc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	categories,
	dailyPlanItems,
	type DailyPlanType,
	type FocusLevel,
	type TimeSlot,
	type TodoPriority
} from '#lib/server/db/schema.js';
import type { SessionUser } from '#lib/server/auth/session.js';
import {
	getDayCycleOffsetMinutes,
	isAfterMidnightInDayCycle,
	resolveActiveDay
} from '#lib/domain/day-cycle.js';
import {
	computePlannedDayBudget,
	detectTimeBlockOverlaps,
	type PlannedBudgetItem,
	type PlannedDayBudgetResult,
	type PlannerItemCategory
} from '#lib/domain/planner.js';
import { projectRoutinesForRange } from '#lib/domain/projection.js';
import { addDays, diffDays } from '#lib/utils/date.js';
import { getActivitySessionCalibrations } from './activity.service.js';
import { getRoutinesPageData, type RoutineView } from './routine.service.js';
import {
	listPlannedTodosForRange,
	listUnscheduledOpenTodos,
	type ActivityTodoView
} from './todo.service.js';
import { listTagsForActivities, type TagRef } from './tag.service.js';

export interface TomorrowPlanItem {
	id: string;
	kind: 'ROUTINE' | 'TODO' | 'PLAN';
	planCategory: PlannerItemCategory; // 'WORK' | 'ROUTINE' | 'EVENT'
	planType?: DailyPlanType;
	time: string | null; // 'HH:MM' or null
	dayOffsetMinutes: number | null;
	isAfterMidnight: boolean;
	timeSlot: TimeSlot;
	allowOverlap: boolean;
	sortOrder: number;
	title: string;
	subtitle: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	estimatedMinutes: number | null;
	isPulledEarly: boolean;
	plannedDate: string;
	dueDate?: string | null;
	priority?: TodoPriority;
	checklistSummary?: { done: number; total: number } | null;
	tagIds: string[];
	tags: TagRef[];
	groups: Array<{ id: string; name: string; preferredTime: string | null }>;
	recurrenceLabel: string | null;
	activityId: string | null;
	activityName: string | null;
	routineId?: string;
	todoId?: string;
	planItemId?: string;
	overlappingWith: string[];
}

export interface TomorrowUpcomingRoutine {
	id: string;
	name: string;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	estimatedMinutes: number;
	preferredTime: string | null;
	groups: Array<{ id: string; name: string }>;
	projectedDate: string;
	daysAfterTomorrow: number;
}

export interface TomorrowRoutineGroupSummary {
	groupId: string;
	name: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	preferredTime: string | null;
	defaultTimeSlot: TimeSlot;
	routineCount: number;
	totalEstimatedMinutes: number;
}

export interface TomorrowUnfinishedTodayItem {
	id: string;
	kind: 'ROUTINE' | 'TODO';
	entityId: string;
	title: string;
	subtitle: string | null;
	estimatedMinutes: number | null;
	focusLevel: FocusLevel;
	categoryColor: string;
	isOverdue: boolean;
	priority?: TodoPriority;
	dueDate?: string | null;
}

export interface TomorrowPlannerData {
	todayStr: string;
	tomorrowStr: string;
	dayCycle: {
		rolloverMinutes: number;
		rolloverHHMM: string;
	};
	schedule: {
		wakeTime: string;
		bedTime: string;
	};
	budget: PlannedDayBudgetResult;
	scheduledItems: TomorrowPlanItem[];
	flexibleItems: TomorrowPlanItem[];
	unfinishedToday: TomorrowUnfinishedTodayItem[];
	backlogTodos: ActivityTodoView[];
	upcomingRoutines: TomorrowUpcomingRoutine[];
	routineGroups: TomorrowRoutineGroupSummary[];
	activities: Array<{
		id: string;
		name: string;
		categoryName: string | null;
		categoryColor: string;
		focusLevel: FocusLevel;
		defaultEstimatedMinutes: number | null;
		historicalAvgMinutes: number | null;
		historicalSampleCount: number;
	}>;
	categories: Array<{ id: string; name: string; color: string }>;
	tags: TagRef[];
}

const SLOT_ORDER: Record<TimeSlot, number> = {
	MORNING: 0,
	AFTERNOON: 1,
	EVENING: 2,
	FLEXIBLE: 3
};

export interface PreloadedTomorrowActivityRow {
	id: string;
	name: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string | null;
	focusLevel: FocusLevel;
	defaultEstimatedMinutes: number | null;
}

export interface TomorrowPlannerOptions {
	activitiesPromise?: Promise<PreloadedTomorrowActivityRow[]>;
}

export async function getTomorrowPlannerData(
	user: SessionUser,
	options?: TomorrowPlannerOptions
): Promise<TomorrowPlannerData> {
	const now = new Date();
	const dayCycle = resolveActiveDay(now, user.timezone, user.wakeTime, user.bedTime);
	const todayStr = dayCycle.activeDateStr;
	const tomorrowStr = addDays(todayStr, 1);
	const upcomingEndStr = addDays(tomorrowStr, 4);

	const planCategories = alias(categories, 'plan_categories');

	const [
		routinesData,
		tomorrowTodos,
		todayUnfinishedTodos,
		rawBacklogTodos,
		tomorrowPlanRows,
		userActivities,
		calibrations
	] = await Promise.all([
		getRoutinesPageData(user.id, user.timezone, {
			activeDateStr: todayStr,
			rolloverMinutes: dayCycle.rolloverMinutes,
			includeHistory: false
		}),
		listPlannedTodosForRange({
			userId: user.id,
			rangeStart: tomorrowStr,
			rangeEnd: tomorrowStr,
			includeTrackedSeconds: false
		}),
		listPlannedTodosForRange({
			userId: user.id,
			rangeStart: todayStr,
			rangeEnd: todayStr,
			includeOverdueOpenBefore: todayStr,
			includeTrackedSeconds: false
		}),
		listUnscheduledOpenTodos(user.id),
		db
			.select({
				id: dailyPlanItems.id,
				title: dailyPlanItems.title,
				itemType: dailyPlanItems.itemType,
				plannedMinutes: dailyPlanItems.plannedMinutes,
				startTime: dailyPlanItems.startTime,
				allowOverlap: dailyPlanItems.allowOverlap,
				completed: dailyPlanItems.completed,
				sortOrder: dailyPlanItems.sortOrder,
				activityId: dailyPlanItems.activityId,
				activityName: activities.name,
				activityFocus: activities.focusLevel,
				categoryId: activities.categoryId,
				categoryName: categories.name,
				categoryColor: categories.color,
				categoryIcon: categories.icon,
				planCategoryId: dailyPlanItems.categoryId,
				planCategoryName: planCategories.name,
				planCategoryColor: planCategories.color,
				planCategoryIcon: planCategories.icon,
				notes: dailyPlanItems.notes
			})
			.from(dailyPlanItems)
			.leftJoin(activities, eq(dailyPlanItems.activityId, activities.id))
			.leftJoin(categories, eq(activities.categoryId, categories.id))
			.leftJoin(planCategories, eq(dailyPlanItems.categoryId, planCategories.id))
			.where(and(eq(dailyPlanItems.userId, user.id), eq(dailyPlanItems.date, tomorrowStr)))
			.orderBy(asc(dailyPlanItems.sortOrder), asc(dailyPlanItems.createdAt)),
		options?.activitiesPromise ??
			db
				.select({
					id: activities.id,
					name: activities.name,
					categoryId: activities.categoryId,
					categoryName: categories.name,
					categoryColor: categories.color,
					focusLevel: activities.focusLevel,
					defaultEstimatedMinutes: activities.defaultEstimatedMinutes
				})
				.from(activities)
				.leftJoin(categories, eq(activities.categoryId, categories.id))
				.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
				.orderBy(asc(activities.name)),
		getActivitySessionCalibrations(user.id)
	]);

	const userCategories = routinesData.categories;

	// Surface overdue / due-soon backlog todos at the top so real deadlines stand out
	const backlogTodos = [...rawBacklogTodos].sort((a, b) => {
		const aUrgent = a.dueDate !== null && a.dueDate <= tomorrowStr;
		const bUrgent = b.dueDate !== null && b.dueDate <= tomorrowStr;
		if (aUrgent !== bUrgent) return aUrgent ? -1 : 1;
		if (aUrgent && bUrgent && a.dueDate !== b.dueDate) {
			return (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
		}
		return 0;
	});

	// Project routines across [tomorrowStr, upcomingEndStr]
	const projectable = routinesData.routines.map((r) => ({
		id: r.id,
		name: r.name,
		sessionGroup: r.sessionGroup,
		estimatedMinutes: r.estimatedMinutes,
		recurrenceType: r.recurrenceType,
		frequencyDays: r.frequencyDays,
		targetDaysOfWeek: r.targetDaysOfWeek,
		targetDayOfMonth: r.targetDayOfMonth,
		lastCompletedDate: r.lastCompletedDate,
		postponedUntil: r.postponedUntil,
		skippedUntil: r.skippedUntil,
		pulledToDate: r.pulledToDate
	}));

	const projectedMap = projectRoutinesForRange({
		routines: projectable,
		completions: [],
		rangeStart: tomorrowStr,
		rangeEnd: upcomingEndStr,
		todayStr
	});

	const routineById = new Map<string, RoutineView>(routinesData.routines.map((r) => [r.id, r]));
	const tomorrowRoutineEvents = projectedMap[tomorrowStr] ?? [];
	const tomorrowRoutineIds = new Set(tomorrowRoutineEvents.map((e) => e.routineId));

	const activityCategoryMap = new Map(userActivities.map((a) => [a.id, a.categoryId]));
	const relevantActivityIds = [
		...new Set([
			...tomorrowTodos.map((t) => t.activityId),
			...tomorrowPlanRows.map((p) => p.activityId).filter((id): id is string => Boolean(id))
		])
	];
	const actTagsMap = await listTagsForActivities(user.id, relevantActivityIds);

	const rollover = dayCycle.rolloverMinutes;
	const scheduledItems: TomorrowPlanItem[] = [];
	const flexibleItems: TomorrowPlanItem[] = [];
	const budgetItems: PlannedBudgetItem[] = [];

	const pushItem = (item: TomorrowPlanItem) => {
		if (item.time) {
			scheduledItems.push(item);
		} else {
			flexibleItems.push(item);
		}
	};

	// 1. Projected routines for tomorrow
	for (const ev of tomorrowRoutineEvents) {
		const r = routineById.get(ev.routineId);
		if (!r) continue;
		const time = r.preferredTime;
		budgetItems.push({
			category: 'ROUTINE',
			minutes: r.estimatedMinutes,
			focusLevel: r.focusLevel
		});
		pushItem({
			id: `routine:${r.id}`,
			kind: 'ROUTINE',
			planCategory: 'ROUTINE',
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, rollover) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, rollover) : false,
			timeSlot: r.timeSlot,
			allowOverlap: r.allowOverlap,
			sortOrder: 1000,
			title: r.name,
			subtitle: r.activityName,
			categoryId: r.categoryId,
			categoryName: r.categoryName,
			categoryColor: r.categoryColor,
			categoryIcon: r.categoryIcon,
			focusLevel: r.focusLevel,
			estimatedMinutes: r.estimatedMinutes,
			isPulledEarly: Boolean(ev.isPulledEarly),
			plannedDate: tomorrowStr,
			tagIds: r.tags.map((t) => t.id),
			tags: r.tags,
			groups: r.groups.map((g) => ({
				id: g.id,
				name: g.name,
				preferredTime: g.preferredTime
			})),
			recurrenceLabel: r.recurrenceLabel,
			activityId: r.activityId,
			activityName: r.activityName,
			routineId: r.id,
			overlappingWith: []
		});
	}

	// 2. Planned open Todos for tomorrow
	for (let idx = 0; idx < tomorrowTodos.length; idx++) {
		const t = tomorrowTodos[idx];
		if (t.status === 'DONE') continue;
		const time = t.preferredTime;
		const actTags = actTagsMap.get(t.activityId) ?? [];
		budgetItems.push({
			category: 'WORK',
			minutes: t.estimatedMinutes ?? 0,
			focusLevel: t.focusLevel
		});
		pushItem({
			id: `todo:${t.id}`,
			kind: 'TODO',
			planCategory: 'WORK',
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, rollover) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, rollover) : false,
			timeSlot: t.timeSlot,
			allowOverlap: t.allowOverlap,
			sortOrder: t.sortOrder ?? idx,
			title: t.title,
			subtitle: t.activityName,
			categoryId: activityCategoryMap.get(t.activityId) ?? null,
			categoryName: t.categoryName,
			categoryColor: t.categoryColor,
			categoryIcon: t.categoryIcon,
			focusLevel: t.focusLevel,
			estimatedMinutes: t.estimatedMinutes,
			isPulledEarly: false,
			plannedDate: tomorrowStr,
			dueDate: t.dueDate,
			priority: t.priority,
			checklistSummary:
				t.checklistItems.length > 0
					? {
							done: t.checklistItems.filter((c) => c.completed).length,
							total: t.checklistItems.length
						}
					: null,
			tagIds: actTags.map((tag) => tag.id),
			tags: actTags,
			groups: [],
			recurrenceLabel: null,
			activityId: t.activityId,
			activityName: t.activityName,
			todoId: t.id,
			overlappingWith: []
		});
	}

	// 3. Daily plan items (Activity Blocks + Events) for tomorrow
	for (const p of tomorrowPlanRows) {
		if (p.completed) continue;
		const time = p.startTime;
		const planCategory: PlannerItemCategory = p.itemType === 'WORK_TARGET' ? 'WORK' : 'EVENT';
		const focusLevel: FocusLevel =
			p.activityFocus ?? (p.itemType === 'WORK_TARGET' ? 'HIGH' : 'MEDIUM');
		const actTags = p.activityId ? (actTagsMap.get(p.activityId) ?? []) : [];

		budgetItems.push({
			category: planCategory,
			minutes: p.plannedMinutes ?? 0,
			focusLevel
		});

		pushItem({
			id: `plan:${p.id}`,
			kind: 'PLAN',
			planCategory,
			planType: p.itemType,
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, rollover) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, rollover) : false,
			timeSlot: 'FLEXIBLE',
			allowOverlap: p.allowOverlap,
			sortOrder: p.sortOrder,
			title: p.itemType === 'WORK_TARGET' && p.activityName ? p.activityName : p.title,
			subtitle: p.itemType === 'WORK_TARGET' ? 'Activity Block' : 'Event',
			categoryId: p.categoryId ?? p.planCategoryId ?? null,
			categoryName: p.categoryName ?? p.planCategoryName ?? null,
			categoryColor: p.categoryColor ?? p.planCategoryColor ?? 'slate',
			categoryIcon: p.categoryIcon ?? p.planCategoryIcon ?? 'folder',
			focusLevel,
			estimatedMinutes: p.plannedMinutes,
			isPulledEarly: false,
			plannedDate: tomorrowStr,
			tagIds: actTags.map((tag) => tag.id),
			tags: actTags,
			groups: [],
			recurrenceLabel: null,
			activityId: p.activityId,
			activityName: p.activityName,
			planItemId: p.id,
			overlappingWith: []
		});
	}

	// Sort Scheduled by day cycle & detect overlaps
	scheduledItems.sort(
		(a, b) =>
			(a.dayOffsetMinutes ?? 9999) - (b.dayOffsetMinutes ?? 9999) || a.title.localeCompare(b.title)
	);

	const overlapMap = detectTimeBlockOverlaps(
		scheduledItems.map((item) => ({
			id: item.id,
			title: item.title,
			time: item.time!,
			estimatedMinutes: item.estimatedMinutes,
			allowOverlap: item.allowOverlap
		})),
		rollover
	);
	for (const item of scheduledItems) {
		item.overlappingWith = overlapMap.get(item.id) ?? [];
	}

	// Sort Flexible: Todos & Plan items by sortOrder, then Routines by timeSlot & name
	flexibleItems.sort((a, b) => {
		const aIsRoutine = a.kind === 'ROUTINE' ? 1 : 0;
		const bIsRoutine = b.kind === 'ROUTINE' ? 1 : 0;
		if (aIsRoutine !== bIsRoutine) return aIsRoutine - bIsRoutine;
		if (aIsRoutine === 0) {
			return a.sortOrder - b.sortOrder || a.title.localeCompare(b.title);
		}
		return SLOT_ORDER[a.timeSlot] - SLOT_ORDER[b.timeSlot] || a.title.localeCompare(b.title);
	});

	// Build Planning Budget
	const budget = computePlannedDayBudget({
		wakeTime: user.wakeTime,
		bedTime: user.bedTime,
		items: budgetItems
	});

	// Build Tomorrow's Routine Group Summaries
	const groupMap = new Map<string, TomorrowRoutineGroupSummary>();
	for (const g of routinesData.groups) {
		groupMap.set(g.id, {
			groupId: g.id,
			name: g.name,
			categoryId: g.categoryId,
			categoryName: g.categoryName,
			categoryColor: g.categoryColor,
			categoryIcon: g.categoryIcon,
			preferredTime: g.preferredTime,
			defaultTimeSlot: g.defaultTimeSlot,
			routineCount: 0,
			totalEstimatedMinutes: 0
		});
	}
	for (const rid of tomorrowRoutineIds) {
		const r = routineById.get(rid);
		if (!r) continue;
		for (const gid of r.groupIds) {
			const entry = groupMap.get(gid);
			if (entry) {
				entry.routineCount += 1;
				entry.totalEstimatedMinutes += r.estimatedMinutes;
			}
		}
	}
	const routineGroups = [...groupMap.values()]
		.filter((g) => g.routineCount > 0)
		.sort((a, b) => {
			if (a.preferredTime && b.preferredTime) {
				const diff =
					getDayCycleOffsetMinutes(a.preferredTime, rollover) -
					getDayCycleOffsetMinutes(b.preferredTime, rollover);
				if (diff !== 0) return diff;
			} else if (a.preferredTime) {
				return -1;
			} else if (b.preferredTime) {
				return 1;
			}
			return (
				SLOT_ORDER[a.defaultTimeSlot] - SLOT_ORDER[b.defaultTimeSlot] ||
				a.name.localeCompare(b.name)
			);
		});

	// Build Upcoming Routines (+1..4 days after tomorrow, excluding ones already on tomorrow)
	const seenUpcomingIds = new Set<string>(tomorrowRoutineIds);
	const upcomingRoutines: TomorrowUpcomingRoutine[] = [];
	for (let offset = 1; offset <= 4; offset++) {
		const dStr = addDays(tomorrowStr, offset);
		const evs = projectedMap[dStr] ?? [];
		for (const ev of evs) {
			if (seenUpcomingIds.has(ev.routineId)) continue;
			seenUpcomingIds.add(ev.routineId);
			const r = routineById.get(ev.routineId);
			if (!r) continue;
			upcomingRoutines.push({
				id: r.id,
				name: r.name,
				categoryName: r.categoryName,
				categoryColor: r.categoryColor,
				categoryIcon: r.categoryIcon,
				focusLevel: r.focusLevel,
				estimatedMinutes: r.estimatedMinutes,
				preferredTime: r.preferredTime,
				groups: r.groups.map((g) => ({ id: g.id, name: g.name })),
				projectedDate: dStr,
				daysAfterTomorrow: diffDays(tomorrowStr, dStr)
			});
		}
	}

	// Build Evening Triage: Unfinished Today (open todos + due routines still pending today)
	const unfinishedToday: TomorrowUnfinishedTodayItem[] = [];
	for (const t of todayUnfinishedTodos) {
		if (t.status === 'DONE') continue;
		unfinishedToday.push({
			id: `todo:${t.id}`,
			kind: 'TODO',
			entityId: t.id,
			title: t.title,
			subtitle: t.activityName,
			estimatedMinutes: t.estimatedMinutes,
			focusLevel: t.focusLevel,
			categoryColor: t.categoryColor,
			isOverdue: t.plannedDate !== null && t.plannedDate < todayStr,
			priority: t.priority,
			dueDate: t.dueDate
		});
	}
	for (const r of routinesData.dueRoutines) {
		if (tomorrowRoutineIds.has(r.id)) continue;
		unfinishedToday.push({
			id: `routine:${r.id}`,
			kind: 'ROUTINE',
			entityId: r.id,
			title: r.name,
			subtitle: r.groups.length > 0 ? r.groups.map((g) => g.name).join(', ') : 'Routine',
			estimatedMinutes: r.estimatedMinutes,
			focusLevel: r.focusLevel,
			categoryColor: r.categoryColor,
			isOverdue: r.status === 'OVERDUE'
		});
	}

	return {
		todayStr,
		tomorrowStr,
		dayCycle: {
			rolloverMinutes: dayCycle.rolloverMinutes,
			rolloverHHMM: dayCycle.rolloverHHMM
		},
		schedule: {
			wakeTime: user.wakeTime,
			bedTime: user.bedTime
		},
		budget,
		scheduledItems,
		flexibleItems,
		unfinishedToday,
		backlogTodos,
		upcomingRoutines,
		routineGroups,
		activities: userActivities.map((a) => {
			const cal = calibrations.get(a.id);
			return {
				id: a.id,
				name: a.name,
				categoryName: a.categoryName,
				categoryColor: a.categoryColor ?? 'slate',
				focusLevel: a.focusLevel,
				defaultEstimatedMinutes: a.defaultEstimatedMinutes,
				historicalAvgMinutes: cal?.averageMinutes ?? null,
				historicalSampleCount: cal?.sampleCount ?? 0
			};
		}),
		categories: userCategories,
		tags: routinesData.tags
	};
}
