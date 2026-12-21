import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activities,
	activitySessions,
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
	type TimeSlot,
	type User
} from '#lib/server/db/schema.js';
import { hashPassword } from '#lib/server/auth/password.js';
import { addDays, startOfIsoWeek, toLocalDateString, zonedDateTimeToUtc } from '#lib/utils/date.js';

export const DEMO_USERNAME = 'demo';
export const DEMO_PASSWORD = 'demo1234';

/**
 * Ensures the `demo` user exists and is populated with a realistic v2 productivity dataset
 * (Categories, Focus Levels, Project Todos, Routine Groups, Scheduled Times, and Sleep Logs).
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

	// 1. Categories & Activities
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

		// 2. Project Todos
		await db.insert(activityTodos).values([
			{
				userId: demoUser.id,
				activityId: actDev.id,
				title: 'Implement daily sleep & focus budget card',
				notes: 'Show committed vs free time with focus level bar',
				status: 'OPEN',
				estimatedMinutes: 60,
				plannedDate: todayStr,
				timeSlot: 'MORNING',
				preferredTime: '09:30',
				sortOrder: 0
			},
			{
				userId: demoUser.id,
				activityId: actDev.id,
				title: 'Add Italian locale messages (it.json)',
				notes: 'Translate Paraglide messages and add language switcher',
				status: 'OPEN',
				estimatedMinutes: 45,
				plannedDate: addDays(todayStr, 1),
				timeSlot: 'AFTERNOON',
				sortOrder: 1
			},
			{
				userId: demoUser.id,
				activityId: actDev.id,
				title: 'Refactor sidebar collapsed alignment',
				status: 'DONE',
				estimatedMinutes: 30,
				plannedDate: addDays(todayStr, -1),
				completedAt: zonedDateTimeToUtc(addDays(todayStr, -1), 16, 0, 0, tz),
				sortOrder: 2
			},
			{
				userId: demoUser.id,
				activityId: actDevops.id,
				title: 'Verify automated PostgreSQL nightly dumps',
				status: 'OPEN',
				estimatedMinutes: 30,
				plannedDate: todayStr,
				timeSlot: 'AFTERNOON',
				sortOrder: 0
			},
			{
				userId: demoUser.id,
				activityId: actStudy.id,
				title: 'Read chapter 5 of Designing Data-Intensive Applications',
				status: 'OPEN',
				estimatedMinutes: 40,
				plannedDate: todayStr,
				timeSlot: 'AFTERNOON',
				sortOrder: 0
			}
		]);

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

	// 4. Fresh Weekly Activity Sessions
	if (devActivityId) {
		await ensureFreshDemoSessions(demoUser, {
			devActivityId,
			devopsActivityId,
			studyActivityId,
			fitnessActivityId,
			houseActivityId,
			podcastActivityId
		});
	}

	// 5. Routine Groups + Routines + Checklist Items + Historical Completions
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

export async function ensureFreshDemoSessions(
	demoUser: User,
	actIds?: {
		devActivityId: string;
		devopsActivityId: string;
		studyActivityId: string;
		fitnessActivityId: string;
		houseActivityId?: string;
		podcastActivityId?: string;
	}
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

	const sessionsToInsert: Array<{
		userId: string;
		activityId: string;
		startAt: Date;
		endAt: Date;
		notes?: string;
	}> = [];

	const addIfValid = (
		activityId: string,
		dateStr: string,
		startH: number,
		startM: number,
		endH: number,
		endM: number,
		notes?: string
	) => {
		const startAt = zonedDateTimeToUtc(dateStr, startH, startM, 0, tz);
		const endAt = zonedDateTimeToUtc(dateStr, endH, endM, 0, tz);
		if (startAt < endAt && endAt <= now) {
			sessionsToInsert.push({ userId: demoUser.id, activityId, startAt, endAt, notes });
		}
	};

	// Previous week (for 14-day trend charts)
	const prevWeekMon = addDays(mondayStr, -7);
	addIfValid(ids.devActivityId, prevWeekMon, 9, 30, 12, 0, 'API endpoint design');
	addIfValid(
		ids.studyActivityId,
		addDays(prevWeekMon, 1),
		14,
		0,
		15,
		30,
		'Database indexing notes'
	);
	addIfValid(ids.devopsActivityId, addDays(prevWeekMon, 2), 10, 0, 12, 0, 'Docker compose setup');
	addIfValid(ids.devActivityId, addDays(prevWeekMon, 3), 9, 0, 12, 15, 'Frontend components');
	addIfValid(
		ids.fitnessActivityId,
		addDays(prevWeekMon, 4),
		17,
		30,
		18,
		30,
		'Upper body + mobility'
	);

	// Current week (including an overlapping Low + Low multitasking example!)
	addIfValid(ids.devActivityId, mondayStr, 9, 30, 12, 30, 'Core domain architecture');
	addIfValid(ids.studyActivityId, mondayStr, 14, 30, 16, 0, 'System design reading');
	addIfValid(ids.devopsActivityId, addDays(mondayStr, 1), 10, 0, 12, 0, 'PostgreSQL backups');
	addIfValid(ids.fitnessActivityId, addDays(mondayStr, 1), 18, 0, 19, 0, '6km run + stretching');
	addIfValid(ids.devActivityId, addDays(mondayStr, 2), 13, 30, 16, 45, 'Daily orchestrator UI');
	if (ids.houseActivityId && ids.podcastActivityId) {
		// Concurrent Cooking (LOW) + Podcast (LOW) to showcase wall-clock union vs raw!
		addIfValid(ids.houseActivityId, addDays(mondayStr, 2), 19, 30, 20, 15, 'Cooked dinner');
		addIfValid(
			ids.podcastActivityId,
			addDays(mondayStr, 2),
			19,
			30,
			20,
			15,
			'Economics podcast while cooking'
		);
	}

	// Today relative session
	const fiftyMinsAgo = new Date(now.getTime() - 50 * 60_000);
	const fiveMinsAgo = new Date(now.getTime() - 5 * 60_000);
	sessionsToInsert.push({
		userId: demoUser.id,
		activityId: ids.devActivityId,
		startAt: fiftyMinsAgo,
		endAt: fiveMinsAgo,
		notes: 'Built focus compatibility & budget engine'
	});

	if (sessionsToInsert.length > 0) {
		await db.insert(activitySessions).values(sessionsToInsert);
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
		groupKey: string;
		name: string;
		description: string;
		focusLevel: FocusLevel;
		timeSlot: TimeSlot;
		preferredTime?: string;
		estimatedMinutes: number;
		recurrenceType: 'DAYS_INTERVAL' | 'WEEKLY_DAYS';
		frequencyDays?: number;
		targetDaysOfWeek?: number[];
		daysSinceLast: number;
		activityId?: string;
		checklist: string[];
	}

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
		// Daily Routine
		{
			groupKey: 'daily_routine',
			name: 'Cook & Eat Dinner',
			description: 'Prepare dinner while listening to a podcast or video',
			focusLevel: 'LOW',
			timeSlot: 'EVENING',
			preferredTime: '19:30',
			estimatedMinutes: 45,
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

	const createdRoutines: Array<{ id: string; estimatedMinutes: number; daysSinceLast: number }> =
		[];

	for (const def of defs) {
		const lastDateStr = addDays(todayStr, -def.daysSinceLast);
		const lastAt = zonedDateTimeToUtc(lastDateStr, 9, 30, 0, tz);

		const [inserted] = await db
			.insert(routines)
			.values({
				userId: demoUser.id,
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
				lastCompletedAt: lastAt,
				lastCompletedDate: lastDateStr
			})
			.returning();

		const targetGroupId = groupIdByKey.get(def.groupKey);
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
			daysSinceLast: def.daysSinceLast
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

	for (const r of createdRoutines) {
		const dStr = addDays(todayStr, -r.daysSinceLast);
		historyRows.push({
			userId: demoUser.id,
			routineId: r.id,
			completedAt: zonedDateTimeToUtc(dStr, 9, 30, 0, tz),
			completedDate: dStr,
			actualDurationSeconds: Math.max(60, Math.round(r.estimatedMinutes * 60 * 0.95)),
			onTime: true,
			notes: 'Completed on schedule'
		});
	}

	for (let dayOffset = 1; dayOffset <= 42; dayOffset++) {
		if (dayOffset === 11 || dayOffset === 23 || dayOffset === 31) continue;

		const dStr = addDays(todayStr, -dayOffset);
		const countForDay = (dayOffset % 4) + 1;
		for (let i = 0; i < countForDay; i++) {
			const r = createdRoutines[(dayOffset + i * 3) % createdRoutines.length];
			if (dayOffset === r.daysSinceLast) continue;

			const variance = ((dayOffset + i) % 3) - 1;
			const actualSec = Math.max(90, r.estimatedMinutes * 60 + variance * 45);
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
}
