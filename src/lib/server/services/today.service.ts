import { and, asc, desc, eq, gte, isNull, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	categories,
	dailyPlanItems,
	type DailyPlanType,
	type FocusLevel,
	type TimeSlot,
	type TodoPriority
} from '#lib/server/db/schema.js';
import type { SessionUser } from '#lib/server/auth/session.js';
import {
	computeDailyBudget,
	type CommittedBudgetItem,
	type DailyBudgetResult
} from '#lib/domain/budget.js';
import {
	computeDayRolloverMinutes,
	formatMinutesToHHMM,
	getDayCycleOffsetMinutes,
	isAfterMidnightInDayCycle,
	resolveActiveDay
} from '#lib/domain/day-cycle.js';
import { computeRawSecondsInRange, computeWallClockSecondsInRange } from '#lib/domain/intervals.js';
import { addDays } from '#lib/utils/date.js';
import { DEMO_USERNAME, ensureFreshDemoSessions } from './demo-seeder.service.js';
import { findUserByUsername } from './auth.service.js';
import { listActiveSessions, type ActiveSessionView } from './session.service.js';
import { getActivitySessionCalibrations } from './activity.service.js';
import {
	getRoutinesPageData,
	type RoutineSessionSummary,
	type RoutineView
} from './routine.service.js';
import {
	listCompletedTodosInRange,
	listOpenTodosByActivity,
	listPlannedTodosForRange,
	listUnplannedDueTodos,
	type ActivityTodoView,
	type CompactTodoRef
} from './todo.service.js';
import { getSleepSummary, type SleepSummary } from './sleep.service.js';
import { listTagsForActivities, type TagRef } from './tag.service.js';
import { listRoutineTimeEntriesInRange } from './time-entries.service.js';

export interface TodayCategoryRef {
	id: string;
	name: string;
	color: string;
}

export interface TodayAgendaItem {
	id: string;
	kind: 'ROUTINE' | 'TODO' | 'PLAN';
	time: string | null; // 'HH:MM' or null for anytime/flexible
	dayOffsetMinutes: number | null;
	isAfterMidnight: boolean;
	timeSlot: TimeSlot;
	allowOverlap: boolean;
	title: string;
	subtitle: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	estimatedMinutes: number | null;
	trackedSeconds: number;
	completed: boolean;
	isOverdue: boolean;
	daysOverdue: number;
	isPulledEarly: boolean;
	plannedDate: string | null;
	dueDate?: string | null;
	priority?: TodoPriority;
	tagIds: string[];
	tags: TagRef[];
	groups: Array<{ id: string; name: string; preferredTime: string | null }>;
	checklistItems: Array<{ id: string; label: string; sortOrder: number; completed?: boolean }>;
	recurrenceLabel: string | null;
	activityId: string | null;
	activityName: string | null;
	routineId?: string;
	todoId?: string;
	planItemId?: string;
	planItemType?: DailyPlanType;
	routine?: RoutineView;
}

export interface TodayPlanItemView {
	id: string;
	title: string;
	itemType: DailyPlanType;
	plannedMinutes: number | null;
	startTime: string | null;
	allowOverlap: boolean;
	completed: boolean;
	activityId: string | null;
	activityName: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	notes: string | null;
}

export interface QuickStartActivityView {
	id: string;
	name: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	defaultEstimatedMinutes: number | null;
	historicalAvgMinutes: number | null;
	historicalSampleCount: number;
	isFavorite: boolean;
	isRunning: boolean;
	openTodos: CompactTodoRef[];
	tags: TagRef[];
}

export interface TodayCommandCenterData {
	todayStr: string;
	currentTimeHHMM: string;
	dayCycle: {
		activeDateStr: string;
		calendarDateStr: string;
		rolloverMinutes: number;
		rolloverHHMM: string;
		isAfterMidnightNow: boolean;
		currentDayOffsetMinutes: number;
	};
	categories: TodayCategoryRef[];
	tags: TagRef[];
	activityTagsById: Record<string, TagRef[]>;
	schedule: {
		wakeTime: string;
		bedTime: string;
		sleepTargetMinutes: number;
	};
	sleep: SleepSummary;
	budget: DailyBudgetResult;
	budgetContext: {
		effectiveWakeTime: string;
		loggedSleepMinutes: number | null;
		trackedWallClockSeconds: number;
		trackedRawSeconds: number;
		committedItems: CommittedBudgetItem[];
		computedAtMs: number;
	};
	activeSessions: ActiveSessionView[];
	agendaScheduled: TodayAgendaItem[];
	agendaFlexible: TodayAgendaItem[];
	dueSessionGroups: RoutineSessionSummary[];
	standaloneDueRoutines: RoutineView[];
	standaloneUpcomingSoonRoutines: RoutineView[];
	dueRoutines: RoutineView[];
	postponedRoutines: RoutineView[];
	completedRoutinesToday: RoutineView[];
	plannedTodos: ActivityTodoView[];
	completedTodosToday: ActivityTodoView[];
	dueSoonUnplannedTodos: ActivityTodoView[];
	planItems: TodayPlanItemView[];
	completedPlanItemsToday: TodayPlanItemView[];
	quickActivities: QuickStartActivityView[];
	hasFavoriteActivities: boolean;
}

const SLOT_ORDER: Record<TimeSlot, number> = {
	MORNING: 0,
	AFTERNOON: 1,
	EVENING: 2,
	FLEXIBLE: 3
};

export interface PreloadedTodayActivityRow {
	id: string;
	name: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string | null;
	categoryIcon: string | null;
	focusLevel: FocusLevel;
	defaultEstimatedMinutes: number | null;
	isFavorite: boolean;
}

export interface TodayCommandCenterOptions {
	activeSessionsPromise?: Promise<ActiveSessionView[]>;
	activitiesPromise?: Promise<PreloadedTodayActivityRow[]>;
}

export async function getTodayCommandCenter(
	user: SessionUser,
	options?: TodayCommandCenterOptions
): Promise<TodayCommandCenterData> {
	if (user.username === DEMO_USERNAME) {
		const fullDemo = await findUserByUsername(DEMO_USERNAME);
		if (fullDemo) {
			await ensureFreshDemoSessions(fullDemo);
		}
	}

	const now = new Date();
	const dayCycle = resolveActiveDay(now, user.timezone, user.wakeTime, user.bedTime);
	const todayStr = dayCycle.activeDateStr;
	const dueSoonCutoffStr = addDays(todayStr, 1);
	const currentTimeHHMM = dayCycle.currentTimeHHMM;
	const dayStartUtc = dayCycle.activeWindowStartUtc;
	const dayEndUtc = dayCycle.activeWindowEndUtc;

	const planCategories = alias(categories, 'plan_categories');

	const [
		todaySessions,
		todayRoutineEntries,
		activeSessions,
		routinesData,
		plannedTodos,
		completedTodosInWindow,
		dueSoonUnplannedTodos,
		planRows,
		sleep,
		rawUserActivities,
		openTodosMap,
		calibrations
	] = await Promise.all([
		db
			.select({
				planItemId: activitySessions.planItemId,
				startAt: activitySessions.startAt,
				endAt: activitySessions.endAt
			})
			.from(activitySessions)
			.where(
				and(
					eq(activitySessions.userId, user.id),
					lt(activitySessions.startAt, dayEndUtc),
					or(isNull(activitySessions.endAt), gte(activitySessions.endAt, dayStartUtc))
				)
			),
		listRoutineTimeEntriesInRange(user.id, dayStartUtc, dayEndUtc),
		options?.activeSessionsPromise ?? listActiveSessions(user.id),
		getRoutinesPageData(user.id, user.timezone, {
			activeDateStr: todayStr,
			rolloverMinutes: dayCycle.rolloverMinutes,
			includeHistory: false
		}),
		listPlannedTodosForRange({
			userId: user.id,
			rangeStart: todayStr,
			rangeEnd: todayStr,
			includeOverdueOpenBefore: todayStr
		}),
		listCompletedTodosInRange(user.id, dayStartUtc, dayEndUtc),
		listUnplannedDueTodos(user.id, dueSoonCutoffStr),
		db
			.select({
				id: dailyPlanItems.id,
				title: dailyPlanItems.title,
				itemType: dailyPlanItems.itemType,
				plannedMinutes: dailyPlanItems.plannedMinutes,
				startTime: dailyPlanItems.startTime,
				allowOverlap: dailyPlanItems.allowOverlap,
				completed: dailyPlanItems.completed,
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
			.where(and(eq(dailyPlanItems.userId, user.id), eq(dailyPlanItems.date, todayStr)))
			.orderBy(asc(dailyPlanItems.sortOrder), asc(dailyPlanItems.createdAt)),
		getSleepSummary(user.id, user.timezone, todayStr),
		options?.activitiesPromise ??
			db
				.select({
					id: activities.id,
					name: activities.name,
					categoryId: activities.categoryId,
					categoryName: categories.name,
					categoryColor: categories.color,
					categoryIcon: categories.icon,
					focusLevel: activities.focusLevel,
					defaultEstimatedMinutes: activities.defaultEstimatedMinutes,
					isFavorite: activities.isFavorite
				})
				.from(activities)
				.leftJoin(categories, eq(activities.categoryId, categories.id))
				.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
				.orderBy(desc(activities.isFavorite), asc(activities.name)),
		listOpenTodosByActivity(user.id),
		getActivitySessionCalibrations(user.id)
	]);

	const userCategories = routinesData.categories;
	const userActivities = [...rawUserActivities].sort(
		(a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name)
	);

	const combinedTodaySpans = [...todaySessions, ...todayRoutineEntries];
	const trackedWallClockSeconds = computeWallClockSecondsInRange(
		combinedTodaySpans,
		dayStartUtc,
		dayEndUtc,
		now
	);
	const trackedRawSeconds = computeRawSecondsInRange(
		combinedTodaySpans,
		dayStartUtc,
		dayEndUtc,
		now
	);

	const completedRoutinesToday = routinesData.routines.filter(
		(r) => r.status === 'COMPLETED_TODAY'
	);

	// Merge completed todos from today
	const completedTodoMap = new Map<string, ActivityTodoView>();
	for (const t of completedTodosInWindow) {
		completedTodoMap.set(t.id, t);
	}
	for (const t of plannedTodos) {
		if (t.status === 'DONE' && !completedTodoMap.has(t.id)) {
			completedTodoMap.set(t.id, t);
		}
	}
	const completedTodosToday = [...completedTodoMap.values()];

	const planItems: TodayPlanItemView[] = planRows.map((p) => ({
		id: p.id,
		title: p.title,
		itemType: p.itemType,
		plannedMinutes: p.plannedMinutes,
		startTime: p.startTime,
		allowOverlap: p.allowOverlap,
		completed: p.completed,
		activityId: p.activityId,
		activityName: p.activityName,
		categoryId: p.categoryId ?? p.planCategoryId ?? null,
		categoryName: p.categoryName ?? p.planCategoryName ?? null,
		categoryColor: p.categoryColor ?? p.planCategoryColor ?? 'slate',
		categoryIcon: p.categoryIcon ?? p.planCategoryIcon ?? 'folder',
		focusLevel: p.activityFocus ?? (p.itemType === 'WORK_TARGET' ? 'HIGH' : 'MEDIUM'),
		notes: p.notes
	}));

	const planItemTrackedSecondsMap = new Map<string, number>();
	for (const s of todaySessions) {
		if (!s.planItemId) continue;
		const startMs = Math.max(s.startAt.getTime(), dayStartUtc.getTime());
		const endMs = Math.min((s.endAt ?? now).getTime(), dayEndUtc.getTime());
		if (endMs > startMs) {
			planItemTrackedSecondsMap.set(
				s.planItemId,
				(planItemTrackedSecondsMap.get(s.planItemId) ?? 0) + Math.floor((endMs - startMs) / 1000)
			);
		}
	}

	const activityCategoryMap = new Map(userActivities.map((a) => [a.id, a.categoryId]));

	// Build committed daily workload items for budget calculator
	const committedItems: CommittedBudgetItem[] = [];
	for (const r of routinesData.dueRoutines) {
		committedItems.push({
			minutes: r.estimatedMinutes,
			focusLevel: r.focusLevel,
			completed: false
		});
	}
	for (const r of completedRoutinesToday) {
		committedItems.push({
			minutes: r.estimatedMinutes,
			focusLevel: r.focusLevel,
			completed: true
		});
	}
	for (const t of plannedTodos) {
		if (t.estimatedMinutes && t.estimatedMinutes > 0) {
			committedItems.push({
				minutes: t.estimatedMinutes,
				focusLevel: t.focusLevel,
				completed: t.status === 'DONE'
			});
		}
	}
	for (const p of planItems) {
		if (p.plannedMinutes && p.plannedMinutes > 0) {
			committedItems.push({
				minutes: p.plannedMinutes,
				focusLevel: p.focusLevel,
				completed: p.completed
			});
		}
	}

	const loggedRolloverMinutes =
		sleep.todayLog?.wakeTimeLabel && sleep.todayLog?.bedTimeLabel
			? computeDayRolloverMinutes(sleep.todayLog.wakeTimeLabel, sleep.todayLog.bedTimeLabel)
			: 0;
	const timelineRolloverMinutes =
		dayCycle.rolloverMinutes > 0 ? dayCycle.rolloverMinutes : loggedRolloverMinutes;
	const timelineRolloverHHMM = formatMinutesToHHMM(timelineRolloverMinutes);
	const currentDayOffsetMinutes = getDayCycleOffsetMinutes(
		currentTimeHHMM,
		timelineRolloverMinutes
	);

	const budget = computeDailyBudget({
		wakeTime: user.wakeTime,
		bedTime: user.bedTime,
		effectiveWakeTime: sleep.todayLog?.wakeTimeLabel ?? user.wakeTime,
		currentTimeHHMM,
		rolloverMinutes: timelineRolloverMinutes,
		sleepTargetMinutes: user.sleepTargetMinutes,
		loggedSleepMinutes: sleep.todayLog?.durationMinutes ?? null,
		trackedWallClockSeconds,
		trackedRawSeconds,
		committedItems
	});

	const allRelevantActivityIds = [
		...new Set([
			...userActivities.map((a) => a.id),
			...plannedTodos.map((t) => t.activityId),
			...planItems.map((p) => p.activityId).filter((id): id is string => Boolean(id))
		])
	];
	const actTagsMap = await listTagsForActivities(user.id, allRelevantActivityIds);
	const activityTagsById: Record<string, TagRef[]> = {};
	for (const [aid, list] of actTagsMap.entries()) {
		activityTagsById[aid] = list;
	}

	// Build unified, deduplicated Today Agenda (every open item appears ONCE, either Scheduled or Flexible)
	const agendaScheduled: TodayAgendaItem[] = [];
	const agendaFlexible: TodayAgendaItem[] = [];

	const pushAgendaItem = (item: TodayAgendaItem) => {
		if (item.time) {
			agendaScheduled.push(item);
		} else {
			agendaFlexible.push(item);
		}
	};

	for (const r of routinesData.dueRoutines) {
		const time = r.preferredTime;
		pushAgendaItem({
			id: `routine:${r.id}`,
			kind: 'ROUTINE',
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, timelineRolloverMinutes) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, timelineRolloverMinutes) : false,
			timeSlot: r.timeSlot,
			allowOverlap: r.allowOverlap,
			title: r.name,
			subtitle: r.activityName,
			categoryId: r.categoryId,
			categoryName: r.categoryName,
			categoryColor: r.categoryColor,
			categoryIcon: r.categoryIcon,
			focusLevel: r.focusLevel,
			estimatedMinutes: r.estimatedMinutes,
			trackedSeconds: 0,
			completed: false,
			isOverdue: r.status === 'OVERDUE',
			daysOverdue: r.daysOverdue,
			isPulledEarly: r.isPulledEarly,
			plannedDate: todayStr,
			tagIds: r.tags.map((t) => t.id),
			tags: r.tags,
			groups: r.groups.map((g) => ({
				id: g.id,
				name: g.name,
				preferredTime: g.preferredTime
			})),
			checklistItems: r.checklistItems,
			recurrenceLabel: r.recurrenceLabel,
			activityId: r.activityId,
			activityName: r.activityName,
			routineId: r.id,
			routine: r
		});
	}

	for (const t of plannedTodos) {
		if (t.status === 'DONE') continue;
		const time = t.preferredTime;
		const actTags = actTagsMap.get(t.activityId) ?? [];
		const isOverdue = t.plannedDate !== null && t.plannedDate < todayStr;
		pushAgendaItem({
			id: `todo:${t.id}`,
			kind: 'TODO',
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, timelineRolloverMinutes) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, timelineRolloverMinutes) : false,
			timeSlot: t.timeSlot,
			allowOverlap: t.allowOverlap,
			title: t.title,
			subtitle: t.activityName,
			categoryId: activityCategoryMap.get(t.activityId) ?? null,
			categoryName: t.categoryName,
			categoryColor: t.categoryColor,
			categoryIcon: t.categoryIcon,
			focusLevel: t.focusLevel,
			estimatedMinutes: t.estimatedMinutes,
			trackedSeconds: t.trackedSeconds,
			completed: false,
			isOverdue,
			daysOverdue: 0,
			isPulledEarly: false,
			plannedDate: t.plannedDate,
			dueDate: t.dueDate,
			priority: t.priority,
			tagIds: actTags.map((tag) => tag.id),
			tags: actTags,
			groups: [],
			checklistItems: t.checklistItems.map((c) => ({
				id: c.id,
				label: c.label,
				sortOrder: c.sortOrder,
				completed: c.completed
			})),
			recurrenceLabel: null,
			activityId: t.activityId,
			activityName: t.activityName,
			todoId: t.id
		});
	}

	for (const p of planItems) {
		if (p.completed) continue;
		const time = p.startTime;
		const actTags = p.activityId ? (actTagsMap.get(p.activityId) ?? []) : [];
		pushAgendaItem({
			id: `plan:${p.id}`,
			kind: 'PLAN',
			time,
			dayOffsetMinutes: time ? getDayCycleOffsetMinutes(time, timelineRolloverMinutes) : null,
			isAfterMidnight: time ? isAfterMidnightInDayCycle(time, timelineRolloverMinutes) : false,
			timeSlot: 'FLEXIBLE',
			allowOverlap: p.allowOverlap,
			title: p.itemType === 'WORK_TARGET' && p.activityName ? p.activityName : p.title,
			subtitle: p.itemType === 'WORK_TARGET' ? 'Activity Block' : 'Event',
			categoryId: p.categoryId,
			categoryName: p.categoryName,
			categoryColor: p.categoryColor,
			categoryIcon: p.categoryIcon,
			focusLevel: p.focusLevel,
			estimatedMinutes: p.plannedMinutes,
			trackedSeconds: planItemTrackedSecondsMap.get(p.id) ?? 0,
			completed: false,
			isOverdue: false,
			daysOverdue: 0,
			isPulledEarly: false,
			plannedDate: todayStr,
			tagIds: actTags.map((tag) => tag.id),
			tags: actTags,
			groups: [],
			checklistItems: [],
			recurrenceLabel: null,
			activityId: p.activityId,
			activityName: p.activityName,
			planItemId: p.id,
			planItemType: p.itemType
		});
	}

	agendaScheduled.sort(
		(a, b) =>
			(a.dayOffsetMinutes ?? 9999) - (b.dayOffsetMinutes ?? 9999) || a.title.localeCompare(b.title)
	);
	agendaFlexible.sort(
		(a, b) =>
			Number(b.isOverdue) - Number(a.isOverdue) ||
			SLOT_ORDER[a.timeSlot] - SLOT_ORDER[b.timeSlot] ||
			a.title.localeCompare(b.title)
	);

	const activeIds = new Set(activeSessions.map((s) => s.activityId));
	const dueSessionGroups = routinesData.sessionSummaries.filter(
		(s) => s.dueTasks > 0 || s.upcomingSoonRoutines.length > 0
	);

	// Order routine groups by suggested start time (within day cycle), then timeSlot, then name
	dueSessionGroups.sort((a, b) => {
		const aDue = a.dueTasks > 0 ? 0 : 1;
		const bDue = b.dueTasks > 0 ? 0 : 1;
		if (aDue !== bDue) return aDue - bDue;
		if (a.preferredTime && b.preferredTime) {
			const diff =
				getDayCycleOffsetMinutes(a.preferredTime, timelineRolloverMinutes) -
				getDayCycleOffsetMinutes(b.preferredTime, timelineRolloverMinutes);
			if (diff !== 0) return diff;
		} else if (a.preferredTime) {
			return -1;
		} else if (b.preferredTime) {
			return 1;
		}
		return (
			SLOT_ORDER[a.defaultTimeSlot] - SLOT_ORDER[b.defaultTimeSlot] ||
			a.sessionGroup.localeCompare(b.sessionGroup)
		);
	});

	const quickActivities: QuickStartActivityView[] = userActivities.map((a) => {
		const cal = calibrations.get(a.id);
		return {
			id: a.id,
			name: a.name,
			categoryId: a.categoryId,
			categoryName: a.categoryName,
			categoryColor: a.categoryColor ?? 'slate',
			categoryIcon: a.categoryIcon ?? 'folder',
			focusLevel: a.focusLevel,
			defaultEstimatedMinutes: a.defaultEstimatedMinutes,
			historicalAvgMinutes: cal?.averageMinutes ?? null,
			historicalSampleCount: cal?.sampleCount ?? 0,
			isFavorite: a.isFavorite,
			isRunning: activeIds.has(a.id),
			openTodos: openTodosMap.get(a.id) ?? [],
			tags: actTagsMap.get(a.id) ?? []
		};
	});

	const completedPlanItemsToday = planItems.filter((p) => p.completed);

	return {
		todayStr,
		currentTimeHHMM,
		dayCycle: {
			activeDateStr: dayCycle.activeDateStr,
			calendarDateStr: dayCycle.calendarDateStr,
			rolloverMinutes: timelineRolloverMinutes,
			rolloverHHMM: timelineRolloverHHMM,
			isAfterMidnightNow: dayCycle.isAfterMidnightNow,
			currentDayOffsetMinutes
		},
		categories: userCategories,
		tags: routinesData.tags,
		activityTagsById,
		schedule: {
			wakeTime: user.wakeTime,
			bedTime: user.bedTime,
			sleepTargetMinutes: user.sleepTargetMinutes
		},
		sleep,
		budget,
		budgetContext: {
			effectiveWakeTime: sleep.todayLog?.wakeTimeLabel ?? user.wakeTime,
			loggedSleepMinutes: sleep.todayLog?.durationMinutes ?? null,
			trackedWallClockSeconds,
			trackedRawSeconds,
			committedItems,
			computedAtMs: now.getTime()
		},
		activeSessions,
		agendaScheduled,
		agendaFlexible,
		dueSessionGroups,
		standaloneDueRoutines: routinesData.standaloneDueRoutines,
		standaloneUpcomingSoonRoutines: routinesData.standaloneUpcomingSoonRoutines,
		dueRoutines: routinesData.dueRoutines,
		postponedRoutines: routinesData.postponedRoutines,
		completedRoutinesToday,
		plannedTodos,
		completedTodosToday,
		dueSoonUnplannedTodos,
		planItems,
		completedPlanItemsToday,
		quickActivities,
		hasFavoriteActivities: quickActivities.some((a) => a.isFavorite)
	};
}
