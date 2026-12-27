import { and, asc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
	activityTodoChecklistItems,
	activityTodos,
	categories,
	dailyPlanItems,
	goals,
	routineChecklistItems,
	routineCompletions,
	routineGroupMemberships,
	routineGroups,
	routines,
	sleepLogs,
	users,
	type FocusLevel,
	type RecurrenceType,
	type TimeSlot,
	type TodoPriority,
	type User
} from '#lib/server/db/schema.js';
import { hashPassword } from '#lib/server/auth/password.js';
import { addDays, startOfIsoWeek, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';

export const DEMO_USERNAME = 'demo';
export const DEMO_PASSWORD = 'demo1234';

type FocusQualityRating = 1 | 2 | 3;

interface DemoActivityIds {
	devActivityId: string;
	devopsActivityId: string;
	studyActivityId: string;
	fitnessActivityId: string;
	houseActivityId?: string;
	podcastActivityId?: string;
}

const MONTHLY_ROUTINE_NAME = 'Monthly Bills & Budget Review';
const ARCHIVED_ROUTINE_NAME = 'Morning Cold Shower Challenge';

/**
 * Returns the most recent monthly occurrence strictly before `todayStr` (YYYY-MM-DD),
 * clamping `targetDayOfMonth` to shorter months (e.g. Feb 28/29).
 */
function previousMonthlyOccurrence(todayStr: string, targetDayOfMonth: number): string {
	const year = Number(todayStr.slice(0, 4));
	const month = Number(todayStr.slice(5, 7));

	const formatClamped = (y: number, m: number, d: number): string => {
		const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
		const clamped = Math.min(Math.max(1, d), daysInMonth);
		return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
	};

	const thisMonthDate = formatClamped(year, month, targetDayOfMonth);
	if (thisMonthDate < todayStr) {
		return thisMonthDate;
	}

	const prevYear = month === 1 ? year - 1 : year;
	const prevMonth = month === 1 ? 12 : month - 1;
	return formatClamped(prevYear, prevMonth, targetDayOfMonth);
}

/**
 * Ensures the `demo` user exists and is populated with a realistic productivity dataset
 * (Categories, Focus Levels, Project Todos with priorities/deadlines/checklists,
 * Routine Groups, Monthly & Archived Routines, Rated Sessions, Calibration History, and Sleep Logs).
 */
export async function ensureDemoUserSeeded(): Promise<User> {
	let [demoUser] = await db.select().from(users).where(eq(users.username, DEMO_USERNAME)).limit(1);

	if (!demoUser) {
		const passwordHash = await hashPassword(DEMO_PASSWORD);
		[demoUser] = await db
			.insert(users)
			.values({
				username: DEMO_USERNAME,
				passwordHash,
				timezone: 'Europe/Rome',
				wakeTime: '08:00',
				bedTime: '23:30',
				sleepTargetMinutes: 480
			})
			.returning();
	}

	const tz = demoUser.timezone;
	const now = new Date();
	const todayStr = toLocalDateString(now, tz);

	// 1. Categories, Activities & Goals
	const existingCats = await db.select().from(categories).where(eq(categories.userId, demoUser.id));

	let catCodingId: string;
	let catStudyId: string;
	let catHealthId: string;
	let catHouseId: string;
	let catLeisureId: string;

	let devActivityId: string;
	let devopsActivityId: string;
	let studyActivityId: string;
	let fitnessActivityId: string;
	let houseActivityId: string;
	let podcastActivityId: string;

	if (existingCats.length === 0) {
		const [catCoding, catStudy, catHealth, catHouse, catLeisure] = await db
			.insert(categories)
			.values([
				{ userId: demoUser.id, name: 'Coding', color: 'blue' },
				{ userId: demoUser.id, name: 'Study & Reading', color: 'violet' },
				{ userId: demoUser.id, name: 'Health & Fitness', color: 'emerald' },
				{ userId: demoUser.id, name: 'House & Life', color: 'amber' },
				{ userId: demoUser.id, name: 'Leisure & Media', color: 'cyan' }
			])
			.returning();

		catCodingId = catCoding.id;
		catStudyId = catStudy.id;
		catHealthId = catHealth.id;
		catHouseId = catHouse.id;
		catLeisureId = catLeisure.id;

		const [actDev, actDevops, actStudy, actFitness, actHouse, actPodcast] = await db
			.insert(activities)
			.values([
				{
					userId: demoUser.id,
					categoryId: catCoding.id,
					name: 'TimeTrack App',
					description: 'SvelteKit 5, Drizzle ORM, and Personal Daily OS features',
					focusLevel: 'HIGH',
					defaultEstimatedMinutes: 90
				},
				{
					userId: demoUser.id,
					categoryId: catCoding.id,
					name: 'Home-Lab & DevOps',
					description: 'Docker multi-stage builds, PostgreSQL tuning, and backups',
					focusLevel: 'HIGH',
					defaultEstimatedMinutes: 60
				},
				{
					userId: demoUser.id,
					categoryId: catStudy.id,
					name: 'Systems & Reading List',
					description: 'Engineering books, distributed systems papers, and reading queue',
					focusLevel: 'HIGH',
					defaultEstimatedMinutes: 45
				},
				{
					userId: demoUser.id,
					categoryId: catHealth.id,
					name: 'Workout & Mobility',
					description: 'Strength training, cardio, and post-session stretching',
					focusLevel: 'MEDIUM',
					defaultEstimatedMinutes: 45
				},
				{
					userId: demoUser.id,
					categoryId: catHouse.id,
					name: 'Cooking & Chores',
					description: 'Meals, kitchen reset, and recurring home upkeep',
					focusLevel: 'LOW',
					defaultEstimatedMinutes: 30
				},
				{
					userId: demoUser.id,
					categoryId: catLeisure.id,
					name: 'Podcasts & YouTube',
					description: 'Tech & economics podcasts, educational videos during chores',
					focusLevel: 'LOW',
					defaultEstimatedMinutes: 30
				}
			])
			.returning();

		devActivityId = actDev.id;
		devopsActivityId = actDevops.id;
		studyActivityId = actStudy.id;
		fitnessActivityId = actFitness.id;
		houseActivityId = actHouse.id;
		podcastActivityId = actPodcast.id;

		// 3. Goals (Weekly Targets & Limits)
		await db.insert(goals).values([
			{
				userId: demoUser.id,
				categoryId: catCoding.id,
				period: 'WEEKLY',
				goalType: 'TARGET',
				targetMinutes: 15 * 60
			},
			{
				userId: demoUser.id,
				categoryId: catStudy.id,
				period: 'WEEKLY',
				goalType: 'TARGET',
				targetMinutes: 6 * 60
			},
			{
				userId: demoUser.id,
				categoryId: catHealth.id,
				period: 'WEEKLY',
				goalType: 'TARGET',
				targetMinutes: 4 * 60
			},
			{
				userId: demoUser.id,
				categoryId: catLeisure.id,
				period: 'WEEKLY',
				goalType: 'LIMIT',
				targetMinutes: 8 * 60
			}
		]);
	} else {
		catCodingId = existingCats.find((c) => c.name === 'Coding')?.id ?? existingCats[0].id;
		catStudyId = existingCats.find((c) => c.name === 'Study & Reading')?.id ?? existingCats[0].id;
		catHealthId = existingCats.find((c) => c.name === 'Health & Fitness')?.id ?? existingCats[0].id;
		catHouseId = existingCats.find((c) => c.name === 'House & Life')?.id ?? existingCats[0].id;
		catLeisureId = existingCats.find((c) => c.name === 'Leisure & Media')?.id ?? existingCats[0].id;

		const userActs = await db.select().from(activities).where(eq(activities.userId, demoUser.id));
		devActivityId = userActs.find((a) => a.name === 'TimeTrack App')?.id ?? userActs[0]?.id;
		devopsActivityId = userActs.find((a) => a.name === 'Home-Lab & DevOps')?.id ?? userActs[0]?.id;
		studyActivityId =
			userActs.find((a) => a.name === 'Systems & Reading List')?.id ?? userActs[0]?.id;
		fitnessActivityId =
			userActs.find((a) => a.name === 'Workout & Mobility')?.id ?? userActs[0]?.id;
		houseActivityId = userActs.find((a) => a.name === 'Cooking & Chores')?.id ?? userActs[0]?.id;
		podcastActivityId =
			userActs.find((a) => a.name === 'Podcasts & YouTube')?.id ?? userActs[0]?.id;
	}

	const actIds: DemoActivityIds | null = devActivityId
		? {
				devActivityId,
				devopsActivityId,
				studyActivityId,
				fitnessActivityId,
				houseActivityId,
				podcastActivityId
			}
		: null;

	// 2. Project Todos (planned + unplanned due-soon/overdue + priorities + micro-checklists)
	if (actIds) {
		await ensureDemoTodos(demoUser, todayStr, tz, actIds);
	}

	// 4. Fresh Weekly & Historical Activity Sessions (with focusQuality & calibration durations)
	if (actIds) {
		await ensureFreshDemoSessions(demoUser, actIds);
		await ensureDemoSessionQualityAndCalibration(demoUser, todayStr, tz, actIds);
	}

	// 5. Routine Groups + Routines (including MONTHLY_DATE + archived + calibrated history)
	const [{ count: routineCount }] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(routines)
		.where(eq(routines.userId, demoUser.id));

	if (routineCount === 0) {
		await seedDemoRoutines(
			demoUser,
			todayStr,
			tz,
			{
				catCodingId,
				catStudyId,
				catHealthId,
				catHouseId,
				catLeisureId
			},
			{
				devActivityId,
				studyActivityId,
				fitnessActivityId,
				houseActivityId
			}
		);
	} else {
		await ensureDemoWave3Routines(demoUser, todayStr, tz, {
			catHealthId,
			catHouseId
		});
	}

	// 6. Daily Plan Items
	const [{ count: planCount }] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(dailyPlanItems)
		.where(eq(dailyPlanItems.userId, demoUser.id));

	if (planCount === 0) {
		const yesterdayStr = addDays(todayStr, -1);
		const tomorrowStr = addDays(todayStr, 1);

		await db.insert(dailyPlanItems).values([
			{
				userId: demoUser.id,
				activityId: devActivityId ?? null,
				date: yesterdayStr,
				title: 'Refactor auth middleware & schema',
				itemType: 'WORK_TARGET',
				plannedMinutes: 180,
				completed: true,
				sortOrder: 0,
				notes: 'Completed Drizzle schema and session tokens'
			},
			{
				userId: demoUser.id,
				date: todayStr,
				title: 'Weekly architecture sync',
				itemType: 'EVENT',
				startTime: '11:30',
				completed: false,
				sortOrder: 0,
				notes: 'Review roadmap and weekly priorities'
			},
			{
				userId: demoUser.id,
				date: todayStr,
				title: 'Pick up parcel from locker',
				itemType: 'EVENT',
				startTime: '18:00',
				completed: false,
				sortOrder: 1
			},
			{
				userId: demoUser.id,
				activityId: devActivityId ?? null,
				date: tomorrowStr,
				title: '4h Feature Sprint',
				itemType: 'WORK_TARGET',
				plannedMinutes: 240,
				completed: false,
				sortOrder: 0
			}
		]);
	}

	// 7. Sleep Logs (last 10 nights)
	const [{ count: sleepCount }] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(sleepLogs)
		.where(eq(sleepLogs.userId, demoUser.id));

	if (sleepCount === 0) {
		const pattern = [465, 480, 440, 495, 470, 510, 450, 480, 460, 475];
		const sleepRows = pattern.map((mins, idx) => {
			const dateStr = addDays(todayStr, -idx);
			const prevDateStr = addDays(dateStr, -1);
			const wakeAt = zonedDateTimeToUtc(dateStr, 7, 45, 0, tz);
			const bedAt = new Date(wakeAt.getTime() - mins * 60_000);
			return {
				userId: demoUser.id,
				date: dateStr,
				bedAt,
				wakeAt,
				durationMinutes: mins,
				quality: mins >= 475 ? 4 : 3,
				notes: idx === 0 ? `Slept from ${prevDateStr} night` : null
			};
		});
		await db.insert(sleepLogs).values(sleepRows);
	}

	return demoUser;
}

interface DemoTodoDef {
	activityId: string;
	title: string;
	notes?: string;
	status: 'OPEN' | 'IN_PROGRESS' | 'DONE';
	priority: TodoPriority;
	estimatedMinutes: number;
	plannedDate?: string | null;
	dueDate?: string | null;
	timeSlot?: TimeSlot;
	preferredTime?: string | null;
	completedAt?: Date | null;
	sortOrder: number;
	checklist?: Array<{ label: string; completed: boolean }>;
}

async function ensureDemoTodos(
	demoUser: User,
	todayStr: string,
	tz: string,
	actIds: DemoActivityIds
): Promise<void> {
	const defs: DemoTodoDef[] = [
		// Core seeded todos (titles & planned semantics preserved for MCP tests and eval cases)
		{
			activityId: actIds.devActivityId,
			title: 'Implement daily sleep & focus budget card',
			notes: 'Show committed vs free time with focus level bar',
			status: 'OPEN',
			priority: 'HIGH',
			estimatedMinutes: 60,
			plannedDate: todayStr,
			timeSlot: 'MORNING',
			preferredTime: '09:30',
			sortOrder: 0,
			checklist: [
				{ label: 'Compute remaining waking budget', completed: true },
				{ label: 'Render focus-level breakdown bar', completed: true },
				{ label: 'Wire live active timer deduction', completed: false }
			]
		},
		{
			activityId: actIds.devActivityId,
			title: 'Add Italian locale messages (it.json)',
			notes: 'Translate Paraglide messages and add language switcher',
			status: 'OPEN',
			priority: 'NORMAL',
			estimatedMinutes: 45,
			plannedDate: addDays(todayStr, 1),
			timeSlot: 'AFTERNOON',
			sortOrder: 1
		},
		{
			activityId: actIds.devActivityId,
			title: 'Refactor sidebar collapsed alignment',
			status: 'DONE',
			priority: 'NORMAL',
			estimatedMinutes: 30,
			plannedDate: addDays(todayStr, -1),
			completedAt: zonedDateTimeToUtc(addDays(todayStr, -1), 16, 0, 0, tz),
			sortOrder: 2
		},
		{
			activityId: actIds.devopsActivityId,
			title: 'Verify automated PostgreSQL nightly dumps',
			status: 'OPEN',
			priority: 'HIGH',
			estimatedMinutes: 30,
			plannedDate: todayStr,
			timeSlot: 'AFTERNOON',
			sortOrder: 0
		},
		{
			activityId: actIds.studyActivityId,
			title: 'Read chapter 5 of Designing Data-Intensive Applications',
			status: 'OPEN',
			priority: 'NORMAL',
			estimatedMinutes: 40,
			plannedDate: todayStr,
			timeSlot: 'AFTERNOON',
			sortOrder: 0
		},
		// Wave 3 todos: unplanned with overdue/nearby dueDates (populates Today Deadlines card),
		// explicit HIGH / LOW priorities, and partially-checked micro-checklists
		{
			activityId: actIds.devopsActivityId,
			title: 'Run NAS SMART health check & snapshot scrub',
			notes: 'Verify drive health reports and prune stale ZFS snapshots',
			status: 'OPEN',
			priority: 'HIGH',
			estimatedMinutes: 35,
			plannedDate: null,
			dueDate: addDays(todayStr, -1), // Overdue by 1 day -> Today Deadlines card
			timeSlot: 'FLEXIBLE',
			sortOrder: 1,
			checklist: [
				{ label: 'Check SMART drive temperatures & error counters', completed: true },
				{ label: 'Trigger ZFS pool scrub', completed: true },
				{ label: 'Verify off-site snapshot sync status', completed: false },
				{ label: 'Prune snapshots older than 90 days', completed: false }
			]
		},
		{
			activityId: actIds.devActivityId,
			title: 'Prepare release notes for Wave 3 milestone',
			notes: 'Summarize priorities, deadlines, monthly routines, and focus quality stats',
			status: 'OPEN',
			priority: 'HIGH',
			estimatedMinutes: 30,
			plannedDate: null,
			dueDate: todayStr, // Due today -> Today Deadlines card
			timeSlot: 'FLEXIBLE',
			sortOrder: 3,
			checklist: [
				{ label: 'Collect merged PR highlights from dev', completed: true },
				{ label: 'Capture updated Today & Stats screenshots', completed: false },
				{ label: 'Publish changelog entry', completed: false }
			]
		},
		...(actIds.houseActivityId
			? [
					{
						activityId: actIds.houseActivityId,
						title: 'Submit monthly utility meter readings',
						notes: 'Electricity and gas portal closes on the next business day',
						status: 'OPEN' as const,
						priority: 'HIGH' as const,
						estimatedMinutes: 15,
						plannedDate: null,
						dueDate: addDays(todayStr, 1), // Due tomorrow -> Today Deadlines card
						timeSlot: 'FLEXIBLE' as const,
						sortOrder: 0
					}
				]
			: []),
		{
			activityId: actIds.studyActivityId,
			title: 'Organize bookmarks & archive read papers',
			notes: 'Tag distributed systems papers and prune stale browser tabs',
			status: 'OPEN',
			priority: 'LOW',
			estimatedMinutes: 25,
			plannedDate: null,
			dueDate: addDays(todayStr, 2), // Upcoming (+2d) -> /todos & Calendar
			timeSlot: 'FLEXIBLE',
			sortOrder: 1,
			checklist: [
				{ label: 'Export reading queue from browser', completed: true },
				{ label: 'Tag papers by topic', completed: false }
			]
		},
		...(actIds.podcastActivityId
			? [
					{
						activityId: actIds.podcastActivityId,
						title: 'Curate weekend tech podcast queue',
						notes: 'Pick 3 episodes for cooking and chores sessions',
						status: 'OPEN' as const,
						priority: 'LOW' as const,
						estimatedMinutes: 15,
						plannedDate: null,
						dueDate: null,
						timeSlot: 'FLEXIBLE' as const,
						sortOrder: 0
					}
				]
			: [])
	];

	const existingTodos = await db
		.select({
			id: activityTodos.id,
			title: activityTodos.title,
			priority: activityTodos.priority
		})
		.from(activityTodos)
		.where(eq(activityTodos.userId, demoUser.id));

	const existingByTitle = new Map(existingTodos.map((t) => [t.title, t]));
	const todosNeedingChecklistCheck: Array<{
		todoId: string;
		checklist: Array<{ label: string; completed: boolean }>;
	}> = [];

	for (const def of defs) {
		const existing = existingByTitle.get(def.title);
		if (!existing) {
			const [inserted] = await db
				.insert(activityTodos)
				.values({
					userId: demoUser.id,
					activityId: def.activityId,
					title: def.title,
					notes: def.notes ?? null,
					status: def.status,
					priority: def.priority,
					estimatedMinutes: def.estimatedMinutes,
					plannedDate: def.plannedDate ?? null,
					dueDate: def.dueDate ?? null,
					timeSlot: def.timeSlot ?? 'FLEXIBLE',
					preferredTime: def.preferredTime ?? null,
					completedAt: def.completedAt ?? null,
					sortOrder: def.sortOrder
				})
				.returning({ id: activityTodos.id });

			if (def.checklist && def.checklist.length > 0) {
				await db.insert(activityTodoChecklistItems).values(
					def.checklist.map((item, idx) => ({
						todoId: inserted.id,
						label: item.label,
						completed: item.completed,
						sortOrder: idx
					}))
				);
			}
		} else {
			if (existing.priority === 'NORMAL' && def.priority !== 'NORMAL') {
				await db
					.update(activityTodos)
					.set({ priority: def.priority })
					.where(eq(activityTodos.id, existing.id));
			}
			if (def.checklist && def.checklist.length > 0) {
				todosNeedingChecklistCheck.push({ todoId: existing.id, checklist: def.checklist });
			}
		}
	}

	if (todosNeedingChecklistCheck.length > 0) {
		const checkIds = todosNeedingChecklistCheck.map((t) => t.todoId);
		const existingChecklistRows = await db
			.select({ todoId: activityTodoChecklistItems.todoId })
			.from(activityTodoChecklistItems)
			.where(inArray(activityTodoChecklistItems.todoId, checkIds));
		const hasChecklist = new Set(existingChecklistRows.map((r) => r.todoId));

		const toInsert: Array<{
			todoId: string;
			label: string;
			completed: boolean;
			sortOrder: number;
		}> = [];
		for (const item of todosNeedingChecklistCheck) {
			if (hasChecklist.has(item.todoId)) continue;
			item.checklist.forEach((step, idx) => {
				toInsert.push({
					todoId: item.todoId,
					label: step.label,
					completed: step.completed,
					sortOrder: idx
				});
			});
		}
		if (toInsert.length > 0) {
			await db.insert(activityTodoChecklistItems).values(toInsert);
		}
	}
}

interface CandidateSession {
	userId: string;
	activityId: string;
	startAt: Date;
	endAt: Date;
	focusQuality: FocusQualityRating | null;
	notes?: string;
}

function buildHistoricalCalibrationSessions(
	demoUser: User,
	ids: DemoActivityIds,
	mondayStr: string,
	tz: string,
	now: Date
): CandidateSession[] {
	const prevWeekMon = addDays(mondayStr, -7);
	const out: CandidateSession[] = [];

	const addIfValid = (
		activityId: string,
		dateStr: string,
		startH: number,
		startM: number,
		endH: number,
		endM: number,
		focusQuality: FocusQualityRating | null,
		notes?: string
	) => {
		const startAt = zonedDateTimeToUtc(dateStr, startH, startM, 0, tz);
		const endAt = zonedDateTimeToUtc(dateStr, endH, endM, 0, tz);
		if (startAt < endAt && endAt <= now) {
			out.push({ userId: demoUser.id, activityId, startAt, endAt, focusQuality, notes });
		}
	};

	// 2–3 weeks ago: gives 30-day /stats trends, quality ratings, and >=3 consistent calibration
	// samples on TimeTrack App (est 90m -> ~150m), Home-Lab & DevOps (est 60m -> ~115m),
	// Systems & Reading List (est 45m -> ~80m), and Workout & Mobility (est 45m -> ~60m)
	addIfValid(
		ids.studyActivityId,
		addDays(prevWeekMon, -12),
		15,
		0,
		16,
		15,
		2,
		'Distributed consensus notes'
	);
	addIfValid(
		ids.devopsActivityId,
		addDays(prevWeekMon, -11),
		10,
		0,
		11,
		55,
		3,
		'Postgres vacuum & index audit'
	);
	addIfValid(
		ids.fitnessActivityId,
		addDays(prevWeekMon, -10),
		17,
		45,
		18,
		50,
		2,
		'Strength circuit + mobility'
	);
	addIfValid(
		ids.devActivityId,
		addDays(prevWeekMon, -8),
		9,
		30,
		12,
		0,
		3,
		'Wave 3 schema & migrations'
	);
	addIfValid(
		ids.devActivityId,
		addDays(prevWeekMon, -6),
		9,
		15,
		11,
		45,
		2,
		'Todo checklists & priorities UI'
	);
	addIfValid(
		ids.studyActivityId,
		addDays(prevWeekMon, -5),
		14,
		30,
		15,
		45,
		1,
		'Storage engines chapter (interrupted)'
	);
	addIfValid(
		ids.devopsActivityId,
		addDays(prevWeekMon, -4),
		10,
		0,
		11,
		50,
		3,
		'Automated backup restore drill'
	);
	addIfValid(
		ids.fitnessActivityId,
		addDays(prevWeekMon, -3),
		18,
		0,
		19,
		0,
		3,
		'Tempo run + hip mobility'
	);

	return out;
}

export async function ensureFreshDemoSessions(
	demoUser: User,
	actIds?: DemoActivityIds
): Promise<void> {
	const tz = demoUser.timezone;
	const now = new Date();
	const todayStr = toLocalDateString(now, tz);
	const mondayStr = startOfIsoWeek(todayStr);
	const weekStartUtc = zonedDateTimeToUtc(mondayStr, 0, 0, 0, tz);

	const existingWeekSessions = await db
		.select({ id: activitySessions.id })
		.from(activitySessions)
		.where(
			and(eq(activitySessions.userId, demoUser.id), gte(activitySessions.startAt, weekStartUtc))
		);

	if (existingWeekSessions.length >= 3) {
		return;
	}

	let ids = actIds;
	if (!ids) {
		const userActs = await db.select().from(activities).where(eq(activities.userId, demoUser.id));
		if (userActs.length === 0) return;
		ids = {
			devActivityId: userActs.find((a) => a.name === 'TimeTrack App')?.id ?? userActs[0].id,
			devopsActivityId: userActs.find((a) => a.name === 'Home-Lab & DevOps')?.id ?? userActs[0].id,
			studyActivityId:
				userActs.find((a) => a.name === 'Systems & Reading List')?.id ?? userActs[0].id,
			fitnessActivityId:
				userActs.find((a) => a.name === 'Workout & Mobility')?.id ?? userActs[0].id,
			houseActivityId: userActs.find((a) => a.name === 'Cooking & Chores')?.id ?? userActs[0].id,
			podcastActivityId: userActs.find((a) => a.name === 'Podcasts & YouTube')?.id ?? userActs[0].id
		};
	}

	const sessionsToInsert: CandidateSession[] = buildHistoricalCalibrationSessions(
		demoUser,
		ids,
		mondayStr,
		tz,
		now
	);

	const addIfValid = (
		activityId: string,
		dateStr: string,
		startH: number,
		startM: number,
		endH: number,
		endM: number,
		focusQuality: FocusQualityRating | null,
		notes?: string
	) => {
		const startAt = zonedDateTimeToUtc(dateStr, startH, startM, 0, tz);
		const endAt = zonedDateTimeToUtc(dateStr, endH, endM, 0, tz);
		if (startAt < endAt && endAt <= now) {
			sessionsToInsert.push({
				userId: demoUser.id,
				activityId,
				startAt,
				endAt,
				focusQuality,
				notes
			});
		}
	};

	// Previous week (for 14-day trend charts & SessionQualityCard)
	const prevWeekMon = addDays(mondayStr, -7);
	addIfValid(ids.devActivityId, prevWeekMon, 9, 30, 12, 0, 3, 'API endpoint design');
	addIfValid(
		ids.studyActivityId,
		addDays(prevWeekMon, 1),
		14,
		0,
		15,
		30,
		2,
		'Database indexing notes'
	);
	addIfValid(
		ids.devopsActivityId,
		addDays(prevWeekMon, 2),
		10,
		0,
		12,
		0,
		2,
		'Docker compose setup'
	);
	addIfValid(ids.devActivityId, addDays(prevWeekMon, 3), 9, 0, 12, 15, 3, 'Frontend components');
	addIfValid(
		ids.fitnessActivityId,
		addDays(prevWeekMon, 4),
		17,
		30,
		18,
		30,
		3,
		'Upper body + mobility'
	);

	// Current week (including an overlapping Low + Low multitasking example & full 1/2/3 quality mix)
	addIfValid(ids.devActivityId, mondayStr, 9, 30, 12, 30, 3, 'Core domain architecture');
	addIfValid(ids.studyActivityId, mondayStr, 14, 30, 16, 0, 1, 'System design reading');
	addIfValid(ids.devopsActivityId, addDays(mondayStr, 1), 10, 0, 12, 0, 3, 'PostgreSQL backups');
	addIfValid(ids.fitnessActivityId, addDays(mondayStr, 1), 18, 0, 19, 0, 2, '6km run + stretching');
	addIfValid(ids.devActivityId, addDays(mondayStr, 2), 13, 30, 16, 45, 2, 'Daily orchestrator UI');
	if (ids.houseActivityId && ids.podcastActivityId) {
		// Concurrent Cooking (LOW) + Podcast (LOW) to showcase wall-clock union vs raw!
		addIfValid(ids.houseActivityId, addDays(mondayStr, 2), 19, 30, 20, 15, null, 'Cooked dinner');
		addIfValid(
			ids.podcastActivityId,
			addDays(mondayStr, 2),
			19,
			30,
			20,
			15,
			null,
			'Economics podcast while cooking'
		);
	}

	// Deduplicate against already-seeded sessions in the last 30 days (makes Monday mornings idempotent too)
	const windowStartUtc = zonedDateTimeToUtc(addDays(prevWeekMon, -14), 0, 0, 0, tz);
	const existingRecent = await db
		.select({
			activityId: activitySessions.activityId,
			startAt: activitySessions.startAt
		})
		.from(activitySessions)
		.where(
			and(eq(activitySessions.userId, demoUser.id), gte(activitySessions.startAt, windowStartUtc))
		);

	const existingKeys = new Set(
		existingRecent.map((s) => `${s.activityId ?? ''}:${s.startAt.getTime()}`)
	);

	const todayStartUtc = zonedDateTimeToUtc(todayStr, 0, 0, 0, tz);
	const hasDevSessionToday = existingRecent.some(
		(s) => s.activityId === ids.devActivityId && s.startAt >= todayStartUtc
	);

	if (!hasDevSessionToday) {
		const fiftyMinsAgo = new Date(now.getTime() - 50 * 60_000);
		const fiveMinsAgo = new Date(now.getTime() - 5 * 60_000);
		sessionsToInsert.push({
			userId: demoUser.id,
			activityId: ids.devActivityId,
			startAt: fiftyMinsAgo,
			endAt: fiveMinsAgo,
			focusQuality: 3,
			notes: 'Built focus compatibility & budget engine'
		});
	}

	const filtered = sessionsToInsert.filter(
		(s) => !existingKeys.has(`${s.activityId}:${s.startAt.getTime()}`)
	);

	if (filtered.length > 0) {
		await db.insert(activitySessions).values(filtered);
	}
}

/**
 * Idempotently upgrades pre-existing `@demo` workspaces with Wave 3 session quality ratings
 * and historical calibration samples without duplicating rows on repeated runs.
 */
async function ensureDemoSessionQualityAndCalibration(
	demoUser: User,
	todayStr: string,
	tz: string,
	ids: DemoActivityIds
): Promise<void> {
	const now = new Date();
	const thirtyDaysAgoUtc = zonedDateTimeToUtc(addDays(todayStr, -30), 0, 0, 0, tz);

	// 1. Ensure historical calibration sessions exist for key activities (idempotent by activityId + startAt)
	const mondayStr = startOfIsoWeek(todayStr);
	const calibrationCandidates = buildHistoricalCalibrationSessions(
		demoUser,
		ids,
		mondayStr,
		tz,
		now
	);

	const existingRecent = await db
		.select({
			id: activitySessions.id,
			activityId: activitySessions.activityId,
			startAt: activitySessions.startAt,
			focusQuality: activitySessions.focusQuality
		})
		.from(activitySessions)
		.where(
			and(
				eq(activitySessions.userId, demoUser.id),
				isNotNull(activitySessions.endAt),
				gte(activitySessions.startAt, thirtyDaysAgoUtc)
			)
		)
		.orderBy(asc(activitySessions.startAt));

	const countByActivity = new Map<string, number>();
	const existingKeys = new Set<string>();
	for (const s of existingRecent) {
		if (s.activityId) {
			countByActivity.set(s.activityId, (countByActivity.get(s.activityId) ?? 0) + 1);
		}
		existingKeys.add(`${s.activityId ?? ''}:${s.startAt.getTime()}`);
	}

	const missingCalibration = calibrationCandidates.filter(
		(c) =>
			(countByActivity.get(c.activityId) ?? 0) < 3 &&
			!existingKeys.has(`${c.activityId}:${c.startAt.getTime()}`)
	);

	if (missingCalibration.length > 0) {
		await db.insert(activitySessions).values(missingCalibration);
	}

	// 2. If an older @demo DB has zero rated sessions in the last 30 days, backfill deterministic 1/2/3 ratings
	const hasAnyRated =
		existingRecent.some((s) => s.focusQuality !== null) ||
		missingCalibration.some((s) => s.focusQuality !== null);

	if (!hasAnyRated && existingRecent.length > 0) {
		const qualityPattern: FocusQualityRating[] = [3, 2, 3, 1, 2, 3];
		const nonCasualIds = new Set(
			[ids.devActivityId, ids.devopsActivityId, ids.studyActivityId, ids.fitnessActivityId].filter(
				Boolean
			)
		);
		let idx = 0;
		for (const s of existingRecent) {
			if (!s.activityId || !nonCasualIds.has(s.activityId)) continue;
			const rating = qualityPattern[idx % qualityPattern.length];
			idx += 1;
			await db
				.update(activitySessions)
				.set({ focusQuality: rating })
				.where(eq(activitySessions.id, s.id));
		}
	}
}

async function seedDemoRoutines(
	demoUser: User,
	todayStr: string,
	tz: string,
	catIds: {
		catCodingId: string;
		catStudyId: string;
		catHealthId: string;
		catHouseId: string;
		catLeisureId: string;
	},
	actIds: {
		devActivityId?: string;
		studyActivityId?: string;
		fitnessActivityId?: string;
		houseActivityId?: string;
	}
): Promise<void> {
	// Create real Routine Groups
	const groupDefs: Array<{
		key: string;
		name: string;
		description: string;
		categoryId: string;
		defaultTimeSlot: TimeSlot;
		sortOrder: number;
	}> = [
		{
			key: 'stay_up_to_date',
			name: 'Stay Up to Date',
			description: 'Daily inbox, reading queue, and planning',
			categoryId: catIds.catStudyId,
			defaultTimeSlot: 'MORNING',
			sortOrder: 0
		},
		{
			key: 'daily_routine',
			name: 'Daily Routine',
			description: 'Meals, mobility, and evening wind-down',
			categoryId: catIds.catHealthId,
			defaultTimeSlot: 'EVENING',
			sortOrder: 1
		},
		{
			key: 'house_bathroom',
			name: 'House — Bathroom',
			description: 'Weekly bathroom cleaning and periodic deep items',
			categoryId: catIds.catHouseId,
			defaultTimeSlot: 'FLEXIBLE',
			sortOrder: 2
		},
		{
			key: 'house_kitchen',
			name: 'House — Kitchen',
			description: 'Daily stove reset and periodic appliance maintenance',
			categoryId: catIds.catHouseId,
			defaultTimeSlot: 'EVENING',
			sortOrder: 3
		},
		{
			key: 'no_brain',
			name: 'No Brain',
			description: 'Quick personal maintenance tasks you can do while listening to a podcast',
			categoryId: catIds.catHouseId,
			defaultTimeSlot: 'FLEXIBLE',
			sortOrder: 4
		}
	];

	const insertedGroups = await db
		.insert(routineGroups)
		.values(
			groupDefs.map((g) => ({
				userId: demoUser.id,
				name: g.name,
				description: g.description,
				categoryId: g.categoryId,
				defaultTimeSlot: g.defaultTimeSlot,
				sortOrder: g.sortOrder
			}))
		)
		.returning();

	const groupIdByKey = new Map(groupDefs.map((g, i) => [g.key, insertedGroups[i].id]));

	interface SeedRoutineDef {
		groupKey?: string;
		categoryId?: string;
		name: string;
		description: string;
		focusLevel: FocusLevel;
		timeSlot: TimeSlot;
		preferredTime?: string;
		estimatedMinutes: number;
		/** Optional realistic historical duration (minutes) to surface DurationCalibrationHint */
		calibrationActualMinutes?: number;
		recurrenceType: RecurrenceType;
		frequencyDays?: number;
		targetDaysOfWeek?: number[];
		targetDayOfMonth?: number;
		daysSinceLast: number;
		lastCompletedDateOverride?: string;
		activityId?: string;
		checklist: string[];
	}

	const lastMonthlyDateStr = previousMonthlyOccurrence(todayStr, 1);

	const defs: SeedRoutineDef[] = [
		// Stay Up to Date
		{
			groupKey: 'stay_up_to_date',
			name: 'Process Daily Emails',
			description: 'Clear inbox, archive newsletters, flag action items',
			focusLevel: 'MEDIUM',
			timeSlot: 'MORNING',
			preferredTime: '09:00',
			estimatedMinutes: 10,
			calibrationActualMinutes: 16, // Consistently takes ~16m vs 10m estimate -> triggers calibration
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			checklist: ['Clear primary inbox', 'Flag replies needed']
		},
		{
			groupKey: 'stay_up_to_date',
			name: 'Read One Reading-List Article',
			description: 'Deep focused read from saved engineering/economics queue',
			focusLevel: 'HIGH',
			timeSlot: 'AFTERNOON',
			estimatedMinutes: 15,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			activityId: actIds.studyActivityId,
			checklist: ['Pick top unread link', 'Take 3 bullet takeaways']
		},
		{
			groupKey: 'stay_up_to_date',
			name: 'Plan Tomorrow',
			description: 'Review today, schedule tomorrow priorities & check time budget',
			focusLevel: 'HIGH',
			timeSlot: 'EVENING',
			preferredTime: '22:00',
			estimatedMinutes: 20,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			checklist: ['Review completed tasks', 'Plan tomorrow todos', 'Check calendar events']
		},
		{
			groupKey: 'stay_up_to_date',
			categoryId: catIds.catHouseId,
			name: MONTHLY_ROUTINE_NAME,
			description: 'Pay recurring utilities, audit subscriptions, and review monthly budget',
			focusLevel: 'MEDIUM',
			timeSlot: 'EVENING',
			estimatedMinutes: 30,
			recurrenceType: 'MONTHLY_DATE',
			targetDayOfMonth: 1,
			daysSinceLast: 1,
			lastCompletedDateOverride: lastMonthlyDateStr,
			checklist: [
				'Review electricity, gas & internet bills',
				'Audit recurring subscriptions',
				'Export monthly budget summary'
			]
		},
		// Daily Routine
		{
			groupKey: 'daily_routine',
			name: 'Cook & Eat Dinner',
			description: 'Prepare dinner while listening to a podcast or video',
			focusLevel: 'LOW',
			timeSlot: 'EVENING',
			preferredTime: '19:30',
			estimatedMinutes: 45,
			calibrationActualMinutes: 35, // Faster than estimated (-10m) -> tests downward calibration
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			activityId: actIds.houseActivityId,
			checklist: []
		},
		{
			groupKey: 'daily_routine',
			name: 'Stretching & Mobility',
			description: 'Full-body decompression and hip/shoulder mobility',
			focusLevel: 'MEDIUM',
			timeSlot: 'EVENING',
			preferredTime: '21:15',
			estimatedMinutes: 15,
			calibrationActualMinutes: 22, // Consistently takes ~22m vs 15m estimate -> triggers calibration
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			activityId: actIds.fitnessActivityId,
			checklist: ['Thoracic spine rotations', 'Hip flexors', 'Hamstrings & calves']
		},
		{
			groupKey: 'daily_routine',
			name: 'Tidy Up Before Bed',
			description: 'Reset desk, kitchen counter, and living room surfaces',
			focusLevel: 'LOW',
			timeSlot: 'EVENING',
			preferredTime: '22:30',
			estimatedMinutes: 15,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			checklist: ['Clear desk', 'Put dishes in dishwasher', 'Prep clothes for tomorrow']
		},
		{
			groupKey: 'daily_routine',
			name: 'Shower, Tea & Bedtime',
			description: 'Wind down, brush teeth, and get in bed on time',
			focusLevel: 'LOW',
			timeSlot: 'EVENING',
			preferredTime: '23:00',
			estimatedMinutes: 30,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			checklist: ['Warm shower', 'Chamomile tea', 'Phone on silent']
		},
		// House — Bathroom (demonstrates Pulling Tomorrow's Rug into Today's Bathroom Clean!)
		{
			groupKey: 'house_bathroom',
			name: 'Clean Bathroom (Core)',
			description: 'Weekly core bathroom cleaning routine',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 20,
			calibrationActualMinutes: 32, // Consistently takes ~32m vs 20m estimate -> triggers calibration
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 7,
			daysSinceLast: 7, // Due today!
			activityId: actIds.houseActivityId,
			checklist: ['Sink & mirror', 'Toilet', 'Bidet', 'Shower & showerhead', 'Soap holder']
		},
		{
			groupKey: 'house_bathroom',
			name: 'Wash Bathroom Rug',
			description: 'Shake out and wash bath mat',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 5,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 14,
			daysSinceLast: 13, // Due TOMORROW — shows in "Coming up soon" for 1-click Pull to Today!
			checklist: []
		},
		{
			groupKey: 'house_bathroom',
			name: 'Descale Shower Walls',
			description: 'Monthly deep scrub of shower glass and tiles',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 15,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 30,
			daysSinceLast: 28, // Due in 2 days — also visible in "Coming up soon"!
			checklist: []
		},
		// House — Kitchen
		{
			groupKey: 'house_kitchen',
			name: 'Wipe Stovetop & Sink',
			description: 'Quick daily stovetop degrease and sink rinse',
			focusLevel: 'LOW',
			timeSlot: 'EVENING',
			estimatedMinutes: 5,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			daysSinceLast: 1,
			checklist: []
		},
		{
			groupKey: 'house_kitchen',
			name: 'Clean Microwave',
			description: 'Steam-wipe interior and turntable',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 14,
			daysSinceLast: 15, // Overdue by 1 day
			checklist: []
		},
		{
			groupKey: 'house_kitchen',
			name: 'Clean Fridge Shelves',
			description: 'Check expired items and wipe shelves',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 20,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 30,
			daysSinceLast: 18, // Upcoming
			checklist: []
		},
		// No Brain
		{
			groupKey: 'no_brain',
			name: 'Refill Omega-3 & Supplements',
			description: 'Top up weekly pill organizer',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 3,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 7,
			daysSinceLast: 7,
			checklist: []
		},
		{
			groupKey: 'no_brain',
			name: 'Trim Beard & Nails',
			description: 'Quick grooming session with podcast on',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 5,
			daysSinceLast: 4, // Due tomorrow
			checklist: []
		},
		{
			groupKey: 'no_brain',
			name: 'Disinfect Phone & Desk Gear',
			description: 'Wipe phone, keyboard, mouse, and headphones',
			focusLevel: 'LOW',
			timeSlot: 'FLEXIBLE',
			estimatedMinutes: 5,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 7,
			daysSinceLast: 8, // Overdue by 1 day
			checklist: []
		}
	];

	const createdRoutines: Array<{
		id: string;
		estimatedMinutes: number;
		targetActualMinutes: number;
		daysSinceLast: number;
		recurrenceType: RecurrenceType;
		lastCompletedDate: string;
	}> = [];

	for (const def of defs) {
		const lastDateStr = def.lastCompletedDateOverride ?? addDays(todayStr, -def.daysSinceLast);
		const lastAt = zonedDateTimeToUtc(lastDateStr, 9, 30, 0, tz);

		const [inserted] = await db
			.insert(routines)
			.values({
				userId: demoUser.id,
				categoryId: def.categoryId ?? null,
				activityId: def.activityId ?? null,
				name: def.name,
				description: def.description,
				focusLevel: def.focusLevel,
				timeSlot: def.timeSlot,
				preferredTime: def.preferredTime ?? null,
				estimatedMinutes: def.estimatedMinutes,
				recurrenceType: def.recurrenceType,
				frequencyDays: def.recurrenceType === 'DAYS_INTERVAL' ? (def.frequencyDays ?? 7) : null,
				targetDaysOfWeek:
					def.recurrenceType === 'WEEKLY_DAYS' ? (def.targetDaysOfWeek ?? [1]) : null,
				targetDayOfMonth:
					def.recurrenceType === 'MONTHLY_DATE' ? (def.targetDayOfMonth ?? 1) : null,
				lastCompletedAt: lastAt,
				lastCompletedDate: lastDateStr
			})
			.returning();

		const targetGroupId = def.groupKey ? groupIdByKey.get(def.groupKey) : undefined;
		if (targetGroupId) {
			await db.insert(routineGroupMemberships).values({
				routineId: inserted.id,
				groupId: targetGroupId,
				sortOrder: 0
			});
		}

		if (def.checklist.length > 0) {
			await db.insert(routineChecklistItems).values(
				def.checklist.map((label, idx) => ({
					routineId: inserted.id,
					label,
					sortOrder: idx
				}))
			);
		}

		createdRoutines.push({
			id: inserted.id,
			estimatedMinutes: def.estimatedMinutes,
			targetActualMinutes: def.calibrationActualMinutes ?? def.estimatedMinutes,
			daysSinceLast: def.daysSinceLast,
			recurrenceType: def.recurrenceType,
			lastCompletedDate: lastDateStr
		});
	}

	// Historical completions over past 42 days for a vibrant Consistency Heatmap
	const historyRows: Array<{
		userId: string;
		routineId: string;
		completedAt: Date;
		completedDate: string;
		actualDurationSeconds: number;
		onTime: boolean;
		notes: string;
	}> = [];

	const regularRoutines = createdRoutines.filter((r) => r.recurrenceType !== 'MONTHLY_DATE');

	for (const r of createdRoutines) {
		historyRows.push({
			userId: demoUser.id,
			routineId: r.id,
			completedAt: zonedDateTimeToUtc(r.lastCompletedDate, 9, 30, 0, tz),
			completedDate: r.lastCompletedDate,
			actualDurationSeconds: Math.max(60, Math.round(r.targetActualMinutes * 60)),
			onTime: true,
			notes: 'Completed on schedule'
		});

		if (r.recurrenceType === 'MONTHLY_DATE') {
			const priorMonthlyStr = previousMonthlyOccurrence(r.lastCompletedDate, 1);
			historyRows.push({
				userId: demoUser.id,
				routineId: r.id,
				completedAt: zonedDateTimeToUtc(priorMonthlyStr, 19, 15, 0, tz),
				completedDate: priorMonthlyStr,
				actualDurationSeconds: 32 * 60,
				onTime: true,
				notes: 'Completed monthly review on schedule'
			});
		}
	}

	for (let dayOffset = 1; dayOffset <= 42; dayOffset++) {
		if (dayOffset === 11 || dayOffset === 23 || dayOffset === 31) continue;

		const dStr = addDays(todayStr, -dayOffset);
		const countForDay = (dayOffset % 4) + 1;
		for (let i = 0; i < countForDay; i++) {
			const r = regularRoutines[(dayOffset + i * 3) % regularRoutines.length];
			if (dayOffset === r.daysSinceLast) continue;

			const variance = ((dayOffset + i) % 3) - 1;
			const actualSec = Math.max(90, r.targetActualMinutes * 60 + variance * 45);
			historyRows.push({
				userId: demoUser.id,
				routineId: r.id,
				completedAt: zonedDateTimeToUtc(dStr, 8 + i * 2, 15, 0, tz),
				completedDate: dStr,
				actualDurationSeconds: actualSec,
				onTime: dayOffset % 9 !== 0,
				notes: 'Demo historical log'
			});
		}
	}

	if (historyRows.length > 0) {
		await db.insert(routineCompletions).values(historyRows);
	}

	// Archived routine with preserved historical completions (visible in "Show archived" & Heatmap)
	await insertArchivedDemoRoutine(demoUser, todayStr, tz, catIds.catHealthId);
}

async function insertArchivedDemoRoutine(
	demoUser: User,
	todayStr: string,
	tz: string,
	catHealthId: string
): Promise<void> {
	const lastDateStr = addDays(todayStr, -14);
	const archivedAt = zonedDateTimeToUtc(addDays(todayStr, -12), 10, 0, 0, tz);

	const [archivedRoutine] = await db
		.insert(routines)
		.values({
			userId: demoUser.id,
			categoryId: catHealthId,
			name: ARCHIVED_ROUTINE_NAME,
			description: 'Archived 30-day morning cold exposure habit — historical completions preserved',
			focusLevel: 'LOW',
			timeSlot: 'MORNING',
			estimatedMinutes: 5,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 1,
			lastCompletedAt: zonedDateTimeToUtc(lastDateStr, 7, 50, 0, tz),
			lastCompletedDate: lastDateStr,
			archivedAt
		})
		.returning({ id: routines.id });

	const historicalOffsets = [14, 16, 18, 20, 22, 26, 30, 35];
	await db.insert(routineCompletions).values(
		historicalOffsets.map((offset, idx) => {
			const dStr = addDays(todayStr, -offset);
			return {
				userId: demoUser.id,
				routineId: archivedRoutine.id,
				completedAt: zonedDateTimeToUtc(dStr, 7, 50, 0, tz),
				completedDate: dStr,
				actualDurationSeconds: 270 + (idx % 3) * 30,
				onTime: true,
				notes: 'Archived challenge historical completion'
			};
		})
	);
}

/**
 * Idempotently upgrades pre-existing `@demo` workspaces with Wave 3 routines
 * (`MONTHLY_DATE`, archived routine with history, and calibrated durations).
 */
async function ensureDemoWave3Routines(
	demoUser: User,
	todayStr: string,
	tz: string,
	catIds: { catHealthId: string; catHouseId: string }
): Promise<void> {
	const existing = await db
		.select({
			id: routines.id,
			name: routines.name,
			recurrenceType: routines.recurrenceType,
			estimatedMinutes: routines.estimatedMinutes,
			archivedAt: routines.archivedAt
		})
		.from(routines)
		.where(eq(routines.userId, demoUser.id));

	// 1. Ensure MONTHLY_DATE routine exists
	const hasMonthly = existing.some(
		(r) => r.recurrenceType === 'MONTHLY_DATE' || r.name === MONTHLY_ROUTINE_NAME
	);
	if (!hasMonthly) {
		const lastMonthlyDateStr = previousMonthlyOccurrence(todayStr, 1);
		const priorMonthlyDateStr = previousMonthlyOccurrence(lastMonthlyDateStr, 1);
		const [inserted] = await db
			.insert(routines)
			.values({
				userId: demoUser.id,
				categoryId: catIds.catHouseId,
				name: MONTHLY_ROUTINE_NAME,
				description: 'Pay recurring utilities, audit subscriptions, and review monthly budget',
				focusLevel: 'MEDIUM',
				timeSlot: 'EVENING',
				estimatedMinutes: 30,
				recurrenceType: 'MONTHLY_DATE',
				frequencyDays: null,
				targetDaysOfWeek: null,
				targetDayOfMonth: 1,
				lastCompletedAt: zonedDateTimeToUtc(lastMonthlyDateStr, 19, 30, 0, tz),
				lastCompletedDate: lastMonthlyDateStr
			})
			.returning({ id: routines.id });

		const [stayUpToDateGroup] = await db
			.select({ id: routineGroups.id })
			.from(routineGroups)
			.where(and(eq(routineGroups.userId, demoUser.id), eq(routineGroups.name, 'Stay Up to Date')))
			.limit(1);
		if (stayUpToDateGroup) {
			await db.insert(routineGroupMemberships).values({
				routineId: inserted.id,
				groupId: stayUpToDateGroup.id,
				sortOrder: 0
			});
		}

		await db.insert(routineChecklistItems).values([
			{ routineId: inserted.id, label: 'Review electricity, gas & internet bills', sortOrder: 0 },
			{ routineId: inserted.id, label: 'Audit recurring subscriptions', sortOrder: 1 },
			{ routineId: inserted.id, label: 'Export monthly budget summary', sortOrder: 2 }
		]);

		await db.insert(routineCompletions).values([
			{
				userId: demoUser.id,
				routineId: inserted.id,
				completedAt: zonedDateTimeToUtc(lastMonthlyDateStr, 19, 30, 0, tz),
				completedDate: lastMonthlyDateStr,
				actualDurationSeconds: 30 * 60,
				onTime: true,
				notes: 'Completed on schedule'
			},
			{
				userId: demoUser.id,
				routineId: inserted.id,
				completedAt: zonedDateTimeToUtc(priorMonthlyDateStr, 19, 15, 0, tz),
				completedDate: priorMonthlyDateStr,
				actualDurationSeconds: 32 * 60,
				onTime: true,
				notes: 'Completed monthly review on schedule'
			}
		]);
	}

	// 2. Ensure archived routine with preserved historical completions exists
	const hasArchived = existing.some(
		(r) => r.archivedAt !== null || r.name === ARCHIVED_ROUTINE_NAME
	);
	if (!hasArchived) {
		await insertArchivedDemoRoutine(demoUser, todayStr, tz, catIds.catHealthId);
	}

	// 3. Ensure at least one routine has calibrated historical completions with a real gap vs estimate
	const calibrationTargets: Array<{ name: string; targetMinutes: number }> = [
		{ name: 'Clean Bathroom (Core)', targetMinutes: 32 },
		{ name: 'Process Daily Emails', targetMinutes: 16 }
	];

	for (const target of calibrationTargets) {
		const row = existing.find((r) => r.name === target.name);
		if (!row) continue;

		const [{ avgSec, cnt }] = await db
			.select({
				avgSec: sql<number>`coalesce(avg(${routineCompletions.actualDurationSeconds}), 0)::double precision`,
				cnt: sql<number>`count(${routineCompletions.actualDurationSeconds})::int`
			})
			.from(routineCompletions)
			.where(
				and(eq(routineCompletions.userId, demoUser.id), eq(routineCompletions.routineId, row.id))
			);

		if (cnt >= 2 && Math.abs(avgSec / 60 - row.estimatedMinutes) < 2) {
			await db
				.update(routineCompletions)
				.set({ actualDurationSeconds: target.targetMinutes * 60 })
				.where(
					and(
						eq(routineCompletions.userId, demoUser.id),
						eq(routineCompletions.routineId, row.id),
						inArray(routineCompletions.notes, ['Demo historical log', 'Completed on schedule'])
					)
				);
		}
	}
}
