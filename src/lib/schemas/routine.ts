import { z } from 'zod';
import { tagNamesListSchema } from './tag.js';

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const routineGroupSchema = z.object({
	name: z.string().trim().min(1, 'Group name is required').max(80),
	description: z.string().trim().max(300).optional().nullable(),
	categoryId: z.string().uuid().optional().nullable(),
	defaultTimeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).default('FLEXIBLE'),
	preferredTime: z
		.string()
		.trim()
		.refine((val) => val === '' || hhmmRegex.test(val), 'Use HH:MM format')
		.optional()
		.nullable()
});

export const routineSchema = z
	.object({
		name: z.string().trim().min(1, 'Routine name is required').max(120),
		description: z.string().trim().max(500).optional().nullable(),
		groupIds: z.array(z.string().uuid()).max(20).default([]),
		newGroupName: z.string().trim().max(80).optional().nullable(),
		categoryId: z.string().uuid().optional().nullable(),
		focusLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('LOW'),
		timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).default('FLEXIBLE'),
		preferredTime: z
			.string()
			.trim()
			.refine((val) => val === '' || hhmmRegex.test(val), 'Use HH:MM format')
			.optional()
			.nullable(),
		estimatedMinutes: z.coerce.number().int().min(1).max(360).default(5),
		recurrenceType: z
			.enum(['DAYS_INTERVAL', 'WEEKLY_DAYS', 'MONTHLY_DATE'])
			.default('DAYS_INTERVAL'),
		frequencyDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
		targetDaysOfWeek: z.array(z.coerce.number().int().min(1).max(7)).max(7).optional().nullable(),
		targetDayOfMonth: z.coerce.number().int().min(1).max(31).optional().nullable(),
		activityId: z.string().uuid().optional().nullable(),
		checklistItems: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
		tagNames: tagNamesListSchema
	})
	.refine(
		(d) =>
			d.recurrenceType !== 'WEEKLY_DAYS' ||
			(Array.isArray(d.targetDaysOfWeek) && d.targetDaysOfWeek.length > 0),
		{
			message: 'Select at least one weekday',
			path: ['targetDaysOfWeek']
		}
	)
	.refine(
		(d) =>
			d.recurrenceType !== 'MONTHLY_DATE' ||
			(typeof d.targetDayOfMonth === 'number' &&
				d.targetDayOfMonth >= 1 &&
				d.targetDayOfMonth <= 31),
		{
			message: 'Choose a day of month between 1 and 31',
			path: ['targetDayOfMonth']
		}
	);

export const batchSessionCompletionSchema = z.object({
	items: z
		.array(
			z.object({
				routineId: z.string().uuid(),
				actualDurationSeconds: z.number().int().min(1).max(86400),
				notes: z.string().max(300).optional().nullable()
			})
		)
		.min(1)
		.max(100)
});

export const updateEstimateSchema = z.object({
	estimatedMinutes: z.number().int().min(1).max(360)
});
