import { z } from 'zod';
import { optionalCalendarDateSchema, optionalTimeHmSchema, uuidSchema } from './common.js';

export const todoSchema = z.object({
	title: z.string().trim().min(1, 'Todo title is required').max(180),
	notes: z.string().trim().max(1000).optional().nullable(),
	priority: z.enum(['LOW', 'NORMAL', 'HIGH']).default('NORMAL'),
	estimatedMinutes: z.preprocess(
		(v) => (v === '' || v === null || v === undefined ? null : Number(v)),
		z.number().int().min(1).max(720).nullable().optional()
	),
	plannedDate: optionalCalendarDateSchema,
	dueDate: optionalCalendarDateSchema,
	timeSlot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']).default('FLEXIBLE'),
	preferredTime: optionalTimeHmSchema,
	focusLevelOverride: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().nullable(),
	checklistItems: z.array(z.string().trim().min(1).max(160)).max(30).optional()
});

export const todoChecklistCommandSchema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('toggle'),
		itemId: uuidSchema,
		completed: z.boolean()
	}),
	z.object({
		action: z.literal('add'),
		label: z.string().trim().min(1, 'Step label is required').max(160)
	}),
	z.object({
		action: z.literal('remove'),
		itemId: uuidSchema
	})
]);

export const createTodoApiSchema = todoSchema.extend({
	activityId: uuidSchema
});

export const startSessionApiSchema = z
	.object({
		activityId: uuidSchema.optional().nullable(),
		planItemId: uuidSchema.optional().nullable(),
		todoId: uuidSchema.optional().nullable(),
		newTodoTitle: z.string().trim().max(180).optional().nullable(),
		stopActivityIds: z.array(uuidSchema).max(20).optional(),
		pomodoroMinutes: z.number().int().min(1).max(240).nullable().optional()
	})
	.refine((d) => Boolean(d.activityId || d.planItemId), {
		message: 'Activity or plan item is required'
	});

export const updatePomodoroSchema = z.object({
	durationMinutes: z.number().int().min(1).max(240).optional(),
	extendMinutes: z.number().int().min(1).max(120).optional(),
	clear: z.boolean().optional(),
	resumeCountdown: z.boolean().optional(),
	resetFromNow: z.boolean().optional()
});

export const stopSessionWrapUpSchema = z.object({
	notes: z.string().trim().max(1000).optional().nullable(),
	focusQuality: z.number().int().min(1).max(3).nullable().optional(),
	markTodoDone: z.boolean().optional(),
	completedTodoIds: z.array(uuidSchema).max(50).optional(),
	markPlanItemDone: z.boolean().optional(),
	nextTodoTitle: z.string().trim().max(180).optional().nullable(),
	nextTodoPlannedDate: optionalCalendarDateSchema,
	nextTodoEstimatedMinutes: z.preprocess(
		(v) => (v === '' || v === null || v === undefined ? null : Number(v)),
		z.number().int().min(1).max(720).nullable().optional()
	),
	discard: z.boolean().optional(),
	overrideEndAt: z.iso.datetime().optional().nullable()
});
