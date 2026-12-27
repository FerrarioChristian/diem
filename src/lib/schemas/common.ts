import { z } from 'zod';

export const uuidSchema = z.uuid();

export const calendarDateSchema = z.iso.date('Invalid date format (YYYY-MM-DD)');

export const optionalCalendarDateSchema = z
	.string()
	.trim()
	.refine((v) => v === '' || calendarDateSchema.safeParse(v).success, 'Invalid date')
	.optional()
	.nullable();

export const timeHmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM format');

export const optionalTimeHmSchema = z
	.string()
	.trim()
	.refine((v) => v === '' || timeHmSchema.safeParse(v).success, 'Use HH:MM format')
	.optional()
	.nullable();

export function isValidUuid(value: string | null | undefined): value is string {
	return typeof value === 'string' && uuidSchema.safeParse(value).success;
}

export function isValidCalendarDate(value: string | null | undefined): value is string {
	return typeof value === 'string' && calendarDateSchema.safeParse(value).success;
}

export function isValidTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: value });
		return true;
	} catch {
		return false;
	}
}
