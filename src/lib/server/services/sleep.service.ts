import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { sleepLogs, users } from '#lib/server/db/schema.js';
import { addDays, zonedDateTimeToUtc } from '#lib/utils/date.js';

export interface SleepLogView {
	id: string;
	date: string;
	bedTimeLabel: string | null;
	wakeTimeLabel: string | null;
	durationMinutes: number;
	quality: number | null;
	notes: string | null;
}

export interface SleepTrendPoint {
	date: string;
	label: string;
	hours: number;
	durationMinutes: number;
	quality: number | null;
}

export interface SleepSummary {
	todayLog: SleepLogView | null;
	average7dMinutes: number | null;
	trend14Days: SleepTrendPoint[];
}

function formatHm(date: Date, timeZone: string): string {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(date);
}

export async function getSleepSummary(
	userId: string,
	timeZone: string,
	todayStr: string
): Promise<SleepSummary> {
	const start14Str = addDays(todayStr, -13);
	const start7Str = addDays(todayStr, -6);

	const rows = await db
		.select()
		.from(sleepLogs)
		.where(
			and(
				eq(sleepLogs.userId, userId),
				gte(sleepLogs.date, start14Str),
				lte(sleepLogs.date, todayStr)
			)
		)
		.orderBy(desc(sleepLogs.date));

	const byDate = new Map(rows.map((r) => [r.date, r]));
	const todayRow = byDate.get(todayStr) ?? null;

	const last7 = rows.filter((r) => r.date >= start7Str);
	const average7dMinutes =
		last7.length > 0
			? Math.round(last7.reduce((sum, r) => sum + r.durationMinutes, 0) / last7.length)
			: null;

	const trend14Days: SleepTrendPoint[] = [];
	for (let i = 0; i < 14; i++) {
		const date = addDays(start14Str, i);
		const row = byDate.get(date);
		const durationMinutes = row?.durationMinutes ?? 0;
		trend14Days.push({
			date,
			label: date.slice(5),
			hours: Math.round((durationMinutes / 60) * 100) / 100,
			durationMinutes,
			quality: row?.quality ?? null
		});
	}

	return {
		todayLog: todayRow
			? {
					id: todayRow.id,
					date: todayRow.date,
					bedTimeLabel: todayRow.bedAt ? formatHm(todayRow.bedAt, timeZone) : null,
					wakeTimeLabel: todayRow.wakeAt ? formatHm(todayRow.wakeAt, timeZone) : null,
					durationMinutes: todayRow.durationMinutes,
					quality: todayRow.quality,
					notes: todayRow.notes
				}
			: null,
		average7dMinutes,
		trend14Days
	};
}

export async function getSleepLogsForRange(
	userId: string,
	rangeStart: string,
	rangeEnd: string
): Promise<Map<string, { durationMinutes: number; quality: number | null }>> {
	const rows = await db
		.select({
			date: sleepLogs.date,
			durationMinutes: sleepLogs.durationMinutes,
			quality: sleepLogs.quality
		})
		.from(sleepLogs)
		.where(
			and(
				eq(sleepLogs.userId, userId),
				gte(sleepLogs.date, rangeStart),
				lte(sleepLogs.date, rangeEnd)
			)
		);

	return new Map(
		rows.map((r) => [r.date, { durationMinutes: r.durationMinutes, quality: r.quality }])
	);
}

export async function upsertSleepLog(
	userId: string,
	timeZone: string,
	input: {
		date: string;
		bedTime?: string | null;
		wakeTime?: string | null;
		durationMinutes: number;
		quality?: number | null;
		notes?: string | null;
	}
): Promise<{ id: string }> {
	const hasTimeUpdate = input.wakeTime !== undefined || input.bedTime !== undefined;
	let wakeAt: Date | null = null;
	let bedAt: Date | null = null;

	if (input.wakeTime && /^\d{2}:\d{2}$/.test(input.wakeTime)) {
		const [wh, wm] = input.wakeTime.split(':').map(Number);
		wakeAt = zonedDateTimeToUtc(input.date, wh, wm, 0, timeZone);
		bedAt = new Date(wakeAt.getTime() - input.durationMinutes * 60_000);
	} else if (input.bedTime && /^\d{2}:\d{2}$/.test(input.bedTime)) {
		const [bh, bm] = input.bedTime.split(':').map(Number);
		// Evening bedtimes (>= 18:00) belong to the previous calendar night relative to wake date.
		const bedDate = bh >= 18 ? addDays(input.date, -1) : input.date;
		bedAt = zonedDateTimeToUtc(bedDate, bh, bm, 0, timeZone);
		wakeAt = new Date(bedAt.getTime() + input.durationMinutes * 60_000);
	}

	const conflictSet: Partial<typeof sleepLogs.$inferInsert> = {
		durationMinutes: input.durationMinutes
	};
	if (hasTimeUpdate) {
		conflictSet.bedAt = bedAt;
		conflictSet.wakeAt = wakeAt;
	}
	if (input.quality !== undefined) {
		conflictSet.quality = input.quality;
	}
	if (input.notes !== undefined) {
		conflictSet.notes = input.notes?.trim() || null;
	}

	const [row] = await db
		.insert(sleepLogs)
		.values({
			userId,
			date: input.date,
			bedAt,
			wakeAt,
			durationMinutes: input.durationMinutes,
			quality: input.quality ?? null,
			notes: input.notes?.trim() || null
		})
		.onConflictDoUpdate({
			target: [sleepLogs.userId, sleepLogs.date],
			set: conflictSet
		})
		.returning({ id: sleepLogs.id });

	return { id: row.id };
}

export async function updateUserSchedule(
	userId: string,
	input: {
		wakeTime: string;
		bedTime: string;
		sleepTargetMinutes: number;
	}
): Promise<void> {
	await db
		.update(users)
		.set({
			wakeTime: input.wakeTime,
			bedTime: input.bedTime,
			sleepTargetMinutes: input.sleepTargetMinutes
		})
		.where(eq(users.id, userId));
}
