import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { sleepLogs, users } from '#lib/server/db/schema.js';
import { addDays, diffDays, zonedDateTimeToUtc } from '#lib/utils/date.js';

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
	todayStr: string,
	range?: { startStr: string; endStr: string }
): Promise<SleepSummary> {
	const useCustomRange = Boolean(range && range.startStr < range.endStr);
	const rawSpanDays = useCustomRange ? diffDays(range!.startStr, range!.endStr) + 1 : 14;
	const trendDays = Math.min(Math.max(rawSpanDays, 1), 90);
	const trendEndStr = useCustomRange ? range!.endStr : todayStr;
	const trendStartStr = useCustomRange
		? addDays(trendEndStr, -(trendDays - 1))
		: addDays(todayStr, -13);
	const fetchStartStr =
		trendStartStr < addDays(todayStr, -13) ? trendStartStr : addDays(todayStr, -13);
	const fetchEndStr = trendEndStr > todayStr ? trendEndStr : todayStr;
	const start7Str = addDays(todayStr, -6);

	const rows = await db
		.select()
		.from(sleepLogs)
		.where(
			and(
				eq(sleepLogs.userId, userId),
				gte(sleepLogs.date, fetchStartStr),
				lte(sleepLogs.date, fetchEndStr)
			)
		)
		.orderBy(desc(sleepLogs.date));

	const byDate = new Map(rows.map((r) => [r.date, r]));
	const todayRow = byDate.get(todayStr) ?? null;

	const avgRows = useCustomRange
		? rows.filter((r) => r.date >= trendStartStr && r.date <= trendEndStr)
		: rows.filter((r) => r.date >= start7Str && r.date <= todayStr);
	const average7dMinutes =
		avgRows.length > 0
			? Math.round(avgRows.reduce((sum, r) => sum + r.durationMinutes, 0) / avgRows.length)
			: null;

	const trend14Days: SleepTrendPoint[] = [];
	for (let i = 0; i < trendDays; i++) {
		const date = addDays(trendStartStr, i);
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
	let wakeAt: Date | null = null;
	let bedAt: Date | null = null;

	if (input.wakeTime && /^\d{2}:\d{2}$/.test(input.wakeTime)) {
		const [wh, wm] = input.wakeTime.split(':').map(Number);
		wakeAt = zonedDateTimeToUtc(input.date, wh, wm, 0, timeZone);
		bedAt = new Date(wakeAt.getTime() - input.durationMinutes * 60_000);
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
			set: {
				bedAt,
				wakeAt,
				durationMinutes: input.durationMinutes,
				quality: input.quality ?? null,
				notes: input.notes?.trim() || null
			}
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
