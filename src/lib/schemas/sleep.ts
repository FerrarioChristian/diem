import { z } from 'zod';
import { calendarDateSchema, optionalTimeHmSchema, timeHmSchema } from './common.js';

export const sleepLogSchema = z.object({
	date: calendarDateSchema,
	bedTime: optionalTimeHmSchema,
	wakeTime: optionalTimeHmSchema,
	durationMinutes: z.coerce.number().int().min(15).max(1440),
	quality: z.preprocess(
		(v) => (v === undefined ? undefined : v === '' || v === null ? null : Number(v)),
		z.number().int().min(1).max(5).nullable().optional()
	),
	notes: z.string().trim().max(400).optional().nullable()
});

export const scheduleSettingsSchema = z.object({
	wakeTime: timeHmSchema,
	bedTime: timeHmSchema,
	sleepTargetMinutes: z.coerce.number().int().min(180).max(960)
});
