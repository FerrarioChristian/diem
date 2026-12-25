import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	categories,
	dailyPlanItems,
	type DailyPlanType
} from '#lib/server/db/schema.js';
import { computeWallClockSecondsInRange, splitSessionByDay } from '#lib/server/domain/duration.js';
import {
	computePlannedDayBudget,
	type PlannerCapacityStatus,
	type PlannedBudgetItem
} from '#lib/server/domain/planner.js';
import {
	projectRoutinesForRange,
	type ProjectedRoutineEvent
} from '#lib/server/domain/projection.js';
import type { FocusLevel } from '#lib/utils/focus.js';
import { getRoutinesAndCompletionsForCalendar } from './routine.service.js';
import { listPlannedTodosForRange, type ActivityTodoView } from './todo.service.js';
import { getSleepLogsForRange } from './sleep.service.js';
import { listRoutineTimeEntriesInRange } from './time-entries.service.js';
import {
	addDays,
	endOfIsoWeek,
	endOfMonth,
	getMonthYear,
	startOfIsoWeek,
	startOfMonth,
	toLocalDateString,
	zonedDateTimeToUtc
} from '#lib/utils/date.js';

export interface CalendarWorkTargetView {
	id: string;
	date: string;
	title: string;
	plannedMinutes: number;
	startTime: string | null;
	activityId: string | null;
	activityName: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryIcon: string;
	focusLevel: FocusLevel;
	notes: string | null;
	sortOrder: number;
}

export interface CalendarPlanEventView {
	id: string;
	date: string;
	title: string;
	itemType: DailyPlanType;
	plannedMinutes: number | null;
	startTime: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	completed: boolean;
	notes: string | null;
	sortOrder: number;
}

export interface CalendarTrackedSessionView {
	id: string;
	activityId: string | null;
	activityName: string;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	startTimeLabel: string;
	durationSeconds: number;
	isActive: boolean;
}

export interface CalendarDayView {
	date: string;
	dayOfMonth: number;
	isCurrentPeriod: boolean;
	isToday: boolean;
	trackedSeconds: number;
	targetMinutes: number;
	plannedTotalMinutes: number;
	wakingCapacityMinutes: number;
	utilizationPercent: number;
	capacityStatus: PlannerCapacityStatus;
	workProgressPercent: number;
	workTargets: CalendarWorkTargetView[];
	plannedTodos: ActivityTodoView[];
	trackedSessions: CalendarTrackedSessionView[];
	routines: ProjectedRoutineEvent[];
	events: CalendarPlanEventView[];
	sleepMinutes: number | null;
}

export interface CalendarRangeView {
	view: 'month' | 'week';
	anchorDate: string;
	todayStr: string;
	tomorrowStr: string;
	wakeTime: string;
	bedTime: string;
	periodLabel: string;
	prevDate: string;
	nextDate: string;
	gridStart: string;
	gridEnd: string;
	days: CalendarDayView[];
	kpis: {
		totalTrackedSeconds: number;
		totalTargetMinutes: number;
		routinesCompleted: number;
		routinesTotal: number;
		eventsCompleted: number;
		eventsTotal: number;
	};
}

const MONTH_NAMES_FULL = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

const MONTH_NAMES_SHORT = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

function formatTimeHm(date: Date, timeZone: string): string {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(date);
}

export async function getCalendarRangeView(params: {
	userId: string;
	timeZone: string;
	view: 'month' | 'week';
	anchorDate?: string | null;
	wakeTime?: string;
	bedTime?: string;
}): Promise<CalendarRangeView> {
	const { userId, timeZone, view, wakeTime = '08:00', bedTime = '23:30' } = params;
	const now = new Date();
	const todayStr = toLocalDateString(now, timeZone);
	const tomorrowStr = addDays(todayStr, 1);
	const anchorDate =
		params.anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(params.anchorDate)
			? params.anchorDate
			: todayStr;

	let gridStart: string;
	let gridEnd: string;
	let periodStart: string;
	let periodEnd: string;
	let periodLabel: string;
	let prevDate: string;
	let nextDate: string;

	if (view === 'week') {
		gridStart = startOfIsoWeek(anchorDate);
		gridEnd = endOfIsoWeek(anchorDate);
		periodStart = gridStart;
		periodEnd = gridEnd;
		prevDate = addDays(gridStart, -7);
		nextDate = addDays(gridStart, 7);

		const sParts = gridStart.split('-').map(Number);
		const eParts = gridEnd.split('-').map(Number);
		const sMonth = MONTH_NAMES_SHORT[sParts[1] - 1];
		const eMonth = MONTH_NAMES_SHORT[eParts[1] - 1];
		periodLabel =
			sParts[1] === eParts[1]
				? `${sMonth} ${sParts[2]} – ${eParts[2]}, ${eParts[0]}`
				: `${sMonth} ${sParts[2]} – ${eMonth} ${eParts[2]}, ${eParts[0]}`;
	} else {
		const { year, month } = getMonthYear(anchorDate);
		periodStart = startOfMonth(year, month);
		periodEnd = endOfMonth(year, month);
		gridStart = startOfIsoWeek(periodStart);
		gridEnd = endOfIsoWeek(periodEnd);
		periodLabel = `${MONTH_NAMES_FULL[month - 1]} ${year}`;

		const prevMonth = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
		const nextMonth = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
		prevDate = startOfMonth(prevMonth.y, prevMonth.m);
		nextDate = startOfMonth(nextMonth.y, nextMonth.m);
	}

	const fetchFromUtc = zonedDateTimeToUtc(addDays(gridStart, -1), 0, 0, 0, timeZone);
	const fetchToUtc = zonedDateTimeToUtc(addDays(gridEnd, 1), 23, 59, 59, timeZone);

	const actCategories = alias(categories, 'act_categories');
	const planCategories = alias(categories, 'plan_categories');
	const sessionPlanCategories = alias(categories, 'session_plan_categories');

	const [planRows, sessionRows, routineEntries, routineBundle, plannedTodoRows, sleepMap] =
		await Promise.all([
			db
				.select({
					id: dailyPlanItems.id,
					date: dailyPlanItems.date,
					title: dailyPlanItems.title,
					itemType: dailyPlanItems.itemType,
					plannedMinutes: dailyPlanItems.plannedMinutes,
					activityId: dailyPlanItems.activityId,
					activityName: activities.name,
					activityFocus: activities.focusLevel,
					actCategoryId: activities.categoryId,
					actCategoryName: actCategories.name,
					actCategoryIcon: actCategories.icon,
					categoryId: dailyPlanItems.categoryId,
					categoryName: planCategories.name,
					categoryColor: planCategories.color,
					categoryIcon: planCategories.icon,
					startTime: dailyPlanItems.startTime,
					completed: dailyPlanItems.completed,
					sortOrder: dailyPlanItems.sortOrder,
					notes: dailyPlanItems.notes
				})
				.from(dailyPlanItems)
				.leftJoin(activities, eq(dailyPlanItems.activityId, activities.id))
				.leftJoin(actCategories, eq(activities.categoryId, actCategories.id))
				.leftJoin(planCategories, eq(dailyPlanItems.categoryId, planCategories.id))
				.where(
					and(
						eq(dailyPlanItems.userId, userId),
						gte(dailyPlanItems.date, gridStart),
						lte(dailyPlanItems.date, gridEnd)
					)
				)
				.orderBy(
					asc(dailyPlanItems.date),
					asc(dailyPlanItems.sortOrder),
					asc(dailyPlanItems.createdAt)
				),
			db
				.select({
					id: activitySessions.id,
					activityId: activitySessions.activityId,
					activityName: activities.name,
					categoryName: categories.name,
					categoryColor: categories.color,
					categoryIcon: categories.icon,
					planTitle: dailyPlanItems.title,
					planCategoryName: sessionPlanCategories.name,
					planCategoryColor: sessionPlanCategories.color,
					planCategoryIcon: sessionPlanCategories.icon,
					startAt: activitySessions.startAt,
					endAt: activitySessions.endAt
				})
				.from(activitySessions)
				.leftJoin(activities, eq(activitySessions.activityId, activities.id))
				.leftJoin(categories, eq(activities.categoryId, categories.id))
				.leftJoin(dailyPlanItems, eq(activitySessions.planItemId, dailyPlanItems.id))
				.leftJoin(sessionPlanCategories, eq(dailyPlanItems.categoryId, sessionPlanCategories.id))
				.where(
					and(
						eq(activitySessions.userId, userId),
						lte(activitySessions.startAt, fetchToUtc),
						or(isNull(activitySessions.endAt), gte(activitySessions.endAt, fetchFromUtc))
					)
				)
				.orderBy(asc(activitySessions.startAt)),
			listRoutineTimeEntriesInRange(userId, fetchFromUtc, fetchToUtc),
			getRoutinesAndCompletionsForCalendar(userId, gridStart, gridEnd),
			listPlannedTodosForRange({ userId, rangeStart: gridStart, rangeEnd: gridEnd }),
			getSleepLogsForRange(userId, gridStart, gridEnd)
		]);

	const todosByDate = new Map<string, ActivityTodoView[]>();
	for (const t of plannedTodoRows) {
		if (!t.plannedDate) continue;
		const list = todosByDate.get(t.plannedDate) ?? [];
		list.push(t);
		todosByDate.set(t.plannedDate, list);
	}

	const routinesByDate = projectRoutinesForRange({
		routines: routineBundle.routines,
		completions: routineBundle.completions,
		rangeStart: gridStart,
		rangeEnd: gridEnd,
		todayStr
	});

	// Group plan items by date
	const workTargetsByDate = new Map<string, CalendarWorkTargetView[]>();
	const eventsByDate = new Map<string, CalendarPlanEventView[]>();

	for (const p of planRows) {
		if (p.itemType === 'WORK_TARGET') {
			const list = workTargetsByDate.get(p.date) ?? [];
			list.push({
				id: p.id,
				date: p.date,
				title: p.activityName ?? p.title,
				plannedMinutes: p.plannedMinutes ?? 60,
				startTime: p.startTime,
				activityId: p.activityId,
				activityName: p.activityName,
				categoryId: p.actCategoryId ?? p.categoryId ?? null,
				categoryName: p.actCategoryName ?? p.categoryName ?? null,
				categoryIcon: p.actCategoryIcon ?? p.categoryIcon ?? 'folder',
				focusLevel: p.activityFocus ?? 'HIGH',
				notes: p.notes,
				sortOrder: p.sortOrder
			});
			workTargetsByDate.set(p.date, list);
		} else {
			const list = eventsByDate.get(p.date) ?? [];
			list.push({
				id: p.id,
				date: p.date,
				title: p.title,
				itemType: p.itemType,
				plannedMinutes: p.plannedMinutes,
				startTime: p.startTime,
				categoryId: p.categoryId,
				categoryName: p.categoryName,
				categoryColor: p.categoryColor ?? 'slate',
				categoryIcon: p.categoryIcon ?? 'folder',
				focusLevel: 'MEDIUM',
				completed: p.completed,
				notes: p.notes,
				sortOrder: p.sortOrder
			});
			eventsByDate.set(p.date, list);
		}
	}

	// Split tracked sessions cleanly across midnight per local day
	const sessionsByDate = new Map<string, CalendarTrackedSessionView[]>();
	for (const s of sessionRows) {
		const slices = splitSessionByDay({ startAt: s.startAt, endAt: s.endAt }, timeZone, now);
		for (const slice of slices) {
			if (slice.date < gridStart || slice.date > gridEnd) continue;
			const list = sessionsByDate.get(slice.date) ?? [];
			list.push({
				id: `${s.id}:${slice.date}`,
				activityId: s.activityId,
				activityName: s.activityName ?? s.planTitle ?? 'Event',
				categoryName: s.categoryName ?? s.planCategoryName ?? null,
				categoryColor: s.categoryColor ?? s.planCategoryColor ?? 'slate',
				categoryIcon: s.categoryIcon ?? s.planCategoryIcon ?? 'folder',
				startTimeLabel:
					slice.date === toLocalDateString(s.startAt, timeZone)
						? formatTimeHm(s.startAt, timeZone)
						: '00:00',
				durationSeconds: slice.seconds,
				isActive: s.endAt === null
			});
			sessionsByDate.set(slice.date, list);
		}
	}

	const days: CalendarDayView[] = [];
	let totalTrackedSeconds = 0;
	let totalTargetMinutes = 0;
	let routinesCompleted = 0;
	let routinesTotal = 0;
	let eventsCompleted = 0;
	let eventsTotal = 0;

	const combinedTrackedSpans = [...sessionRows, ...routineEntries];
	let cursor = gridStart;
	while (cursor <= gridEnd) {
		const isCurrentPeriod = cursor >= periodStart && cursor <= periodEnd;
		const workTargets = workTargetsByDate.get(cursor) ?? [];
		const plannedTodos = todosByDate.get(cursor) ?? [];
		const trackedSessions = sessionsByDate.get(cursor) ?? [];
		const dayRoutines = routinesByDate[cursor] ?? [];
		const events = eventsByDate.get(cursor) ?? [];
		const sleepMinutes = sleepMap.get(cursor)?.durationMinutes ?? null;

		const dayStartUtc = zonedDateTimeToUtc(cursor, 0, 0, 0, timeZone);
		const dayEndUtc = zonedDateTimeToUtc(addDays(cursor, 1), 0, 0, 0, timeZone);
		const trackedSeconds = computeWallClockSecondsInRange(
			combinedTrackedSpans,
			dayStartUtc,
			dayEndUtc,
			now
		);
		const targetMinutes =
			workTargets.reduce((acc, wt) => acc + wt.plannedMinutes, 0) +
			plannedTodos.reduce((acc, t) => acc + (t.estimatedMinutes ?? 0), 0);
		const workProgressPercent =
			targetMinutes > 0
				? Math.min(100, Math.round((trackedSeconds / (targetMinutes * 60)) * 100))
				: 0;

		const workloadItems: PlannedBudgetItem[] = [
			...workTargets.map((wt) => ({
				category: 'WORK' as const,
				minutes: wt.plannedMinutes,
				focusLevel: wt.focusLevel
			})),
			...plannedTodos.map((t) => ({
				category: 'WORK' as const,
				minutes: t.estimatedMinutes ?? 0,
				focusLevel: t.focusLevel
			})),
			...dayRoutines.map((r) => ({
				category: 'ROUTINE' as const,
				minutes: r.estimatedMinutes,
				focusLevel: r.focusLevel
			})),
			...events.map((ev) => ({
				category: 'EVENT' as const,
				minutes: ev.plannedMinutes ?? 0,
				focusLevel: ev.focusLevel
			}))
		];
		const dayBudget = computePlannedDayBudget({ wakeTime, bedTime, items: workloadItems });

		if (isCurrentPeriod) {
			totalTrackedSeconds += trackedSeconds;
			totalTargetMinutes += targetMinutes;
			routinesCompleted += dayRoutines.filter((r) => r.status === 'COMPLETED').length;
			routinesTotal += dayRoutines.length;
			eventsTotal += events.length;
			eventsCompleted += events.filter((e) => e.completed).length;
		}

		days.push({
			date: cursor,
			dayOfMonth: Number(cursor.slice(8, 10)),
			isCurrentPeriod,
			isToday: cursor === todayStr,
			trackedSeconds,
			targetMinutes,
			plannedTotalMinutes: dayBudget.totalPlannedMinutes,
			wakingCapacityMinutes: dayBudget.wakingCapacityMinutes,
			utilizationPercent: dayBudget.utilizationPercent,
			capacityStatus: dayBudget.status,
			workProgressPercent,
			workTargets,
			plannedTodos,
			trackedSessions,
			routines: dayRoutines,
			events,
			sleepMinutes
		});

		cursor = addDays(cursor, 1);
	}

	return {
		view,
		anchorDate,
		todayStr,
		tomorrowStr,
		wakeTime,
		bedTime,
		periodLabel,
		prevDate,
		nextDate,
		gridStart,
		gridEnd,
		days,
		kpis: {
			totalTrackedSeconds,
			totalTargetMinutes,
			routinesCompleted,
			routinesTotal,
			eventsCompleted,
			eventsTotal
		}
	};
}

async function verifyOwnedActivity(
	userId: string,
	activityId: string | null | undefined
): Promise<{ id: string; name: string } | null> {
	if (!activityId) return null;
	const [owned] = await db
		.select({ id: activities.id, name: activities.name })
		.from(activities)
		.where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
		.limit(1);
	return owned ?? null;
}

async function verifyOwnedCategory(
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

async function getNextPlanItemSortOrder(userId: string, date: string): Promise<number> {
	const existingOnDay = await db
		.select({ sortOrder: dailyPlanItems.sortOrder })
		.from(dailyPlanItems)
		.where(and(eq(dailyPlanItems.userId, userId), eq(dailyPlanItems.date, date)));

	return existingOnDay.length > 0 ? Math.max(...existingOnDay.map((r) => r.sortOrder)) + 1 : 0;
}

export async function createPlanItem(
	userId: string,
	input: {
		date: string;
		title?: string;
		itemType: DailyPlanType;
		plannedMinutes?: number | null;
		activityId?: string | null;
		categoryId?: string | null;
		startTime?: string | null;
		notes?: string | null;
	}
): Promise<{ id: string }> {
	const ownedActivity =
		input.itemType === 'WORK_TARGET' ? await verifyOwnedActivity(userId, input.activityId) : null;
	const safeCategoryId =
		input.itemType !== 'WORK_TARGET' ? await verifyOwnedCategory(userId, input.categoryId) : null;
	const resolvedTitle =
		input.itemType === 'WORK_TARGET' && ownedActivity
			? ownedActivity.name
			: (input.title ?? '').trim() || 'Untitled';
	const normalizedType: DailyPlanType = input.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT';

	const nextSort = await getNextPlanItemSortOrder(userId, input.date);

	const [created] = await db
		.insert(dailyPlanItems)
		.values({
			userId,
			date: input.date,
			title: resolvedTitle,
			itemType: normalizedType,
			plannedMinutes:
				normalizedType === 'WORK_TARGET'
					? (input.plannedMinutes ?? 60)
					: (input.plannedMinutes ?? null),
			activityId: ownedActivity?.id ?? null,
			categoryId: safeCategoryId,
			startTime: input.startTime?.trim() || null,
			notes: input.notes?.trim() || null,
			sortOrder: nextSort
		})
		.returning({ id: dailyPlanItems.id });

	return { id: created.id };
}

export async function updatePlanItem(
	userId: string,
	itemId: string,
	input: {
		date: string;
		title?: string;
		itemType: DailyPlanType;
		plannedMinutes?: number | null;
		activityId?: string | null;
		categoryId?: string | null;
		startTime?: string | null;
		notes?: string | null;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const ownedActivity =
		input.itemType === 'WORK_TARGET' ? await verifyOwnedActivity(userId, input.activityId) : null;
	const safeCategoryId =
		input.itemType !== 'WORK_TARGET' ? await verifyOwnedCategory(userId, input.categoryId) : null;
	const resolvedTitle =
		input.itemType === 'WORK_TARGET' && ownedActivity
			? ownedActivity.name
			: (input.title ?? '').trim() || 'Untitled';
	const normalizedType: DailyPlanType = input.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT';

	const updated = await db
		.update(dailyPlanItems)
		.set({
			date: input.date,
			title: resolvedTitle,
			itemType: normalizedType,
			plannedMinutes:
				normalizedType === 'WORK_TARGET'
					? (input.plannedMinutes ?? 60)
					: (input.plannedMinutes ?? null),
			activityId: ownedActivity?.id ?? null,
			categoryId: safeCategoryId,
			startTime: input.startTime?.trim() || null,
			notes: input.notes?.trim() || null
		})
		.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)))
		.returning({ id: dailyPlanItems.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function reschedulePlanItem(
	userId: string,
	itemId: string,
	input: { date?: string; startTime?: string | null; plannedMinutes?: number | null }
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const setValues: Partial<{
		date: string;
		startTime: string | null;
		plannedMinutes: number | null;
		sortOrder: number;
	}> = {};
	if (input.date !== undefined) setValues.date = input.date;
	if (input.startTime !== undefined) setValues.startTime = input.startTime?.trim() || null;
	if (input.plannedMinutes !== undefined) setValues.plannedMinutes = input.plannedMinutes;

	if (Object.keys(setValues).length === 0) return { ok: true };

	if (input.date !== undefined) {
		const [existing] = await db
			.select({ date: dailyPlanItems.date })
			.from(dailyPlanItems)
			.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)))
			.limit(1);
		if (!existing) return { ok: false, error: 'NOT_FOUND' };
		if (existing.date !== input.date) {
			setValues.sortOrder = await getNextPlanItemSortOrder(userId, input.date);
		}
	}

	const updated = await db
		.update(dailyPlanItems)
		.set(setValues)
		.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)))
		.returning({ id: dailyPlanItems.id });

	if (updated.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}

export async function togglePlanItem(
	userId: string,
	itemId: string
): Promise<{ ok: true; completed: boolean } | { ok: false; error: 'NOT_FOUND' }> {
	const [existing] = await db
		.select({ id: dailyPlanItems.id, completed: dailyPlanItems.completed })
		.from(dailyPlanItems)
		.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)))
		.limit(1);

	if (!existing) return { ok: false, error: 'NOT_FOUND' };

	const nextVal = !existing.completed;
	await db
		.update(dailyPlanItems)
		.set({ completed: nextVal })
		.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)));

	return { ok: true, completed: nextVal };
}

export async function deletePlanItem(
	userId: string,
	itemId: string
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' }> {
	const deleted = await db
		.delete(dailyPlanItems)
		.where(and(eq(dailyPlanItems.id, itemId), eq(dailyPlanItems.userId, userId)))
		.returning({ id: dailyPlanItems.id });

	if (deleted.length === 0) return { ok: false, error: 'NOT_FOUND' };
	return { ok: true };
}
