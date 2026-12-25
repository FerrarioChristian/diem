import { fail } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { todoSchema } from '#lib/schemas/todo.js';
import {
	createPlanItem,
	getCalendarRangeView,
	updatePlanItem
} from '#lib/server/services/calendar.service.js';
import { createTodo, listUnscheduledOpenTodos } from '#lib/server/services/todo.service.js';

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user!;
	const viewParam = url.searchParams.get('view');
	const view: 'month' | 'week' = viewParam === 'month' ? 'month' : 'week';
	const dateParam = url.searchParams.get('date');

	const [calendar, userActivities, userCategories, backlogTodos] = await Promise.all([
		getCalendarRangeView({
			userId: user.id,
			timeZone: user.timezone,
			view,
			anchorDate: dateParam,
			wakeTime: user.wakeTime,
			bedTime: user.bedTime
		}),
		db
			.select({
				id: activities.id,
				name: activities.name,
				categoryName: categories.name,
				categoryColor: categories.color,
				defaultEstimatedMinutes: activities.defaultEstimatedMinutes
			})
			.from(activities)
			.leftJoin(categories, eq(activities.categoryId, categories.id))
			.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name)),
		db
			.select({
				id: categories.id,
				name: categories.name,
				color: categories.color,
				icon: categories.icon
			})
			.from(categories)
			.where(eq(categories.userId, user.id))
			.orderBy(asc(categories.name)),
		listUnscheduledOpenTodos(user.id)
	]);

	return {
		calendar,
		activities: userActivities.map((a) => ({
			...a,
			categoryColor: a.categoryColor ?? 'slate'
		})),
		categories: userCategories,
		backlogTodos
	};
};

export const actions: Actions = {
	createPlanItem: async ({ locals, request }) => {
		const fd = await request.formData();
		const parsed = dailyPlanItemSchema.safeParse({
			date: fd.get('date'),
			title: fd.get('title') ?? '',
			itemType: fd.get('itemType'),
			plannedHours: fd.get('plannedHours') || null,
			plannedMinutes: fd.get('plannedMinutes') || null,
			activityId: fd.get('activityId') || null,
			categoryId: fd.get('categoryId') || null,
			startTime: fd.get('startTime') || null,
			notes: fd.get('notes') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}

		const resolvedMinutes =
			parsed.data.plannedMinutes && parsed.data.plannedMinutes > 0
				? parsed.data.plannedMinutes
				: parsed.data.plannedHours && parsed.data.plannedHours > 0
					? Math.round(parsed.data.plannedHours * 60)
					: null;

		const plannedMinutes =
			parsed.data.itemType === 'WORK_TARGET' ? (resolvedMinutes ?? 60) : resolvedMinutes;

		await createPlanItem(locals.user!.id, {
			date: parsed.data.date,
			title: parsed.data.title,
			itemType: parsed.data.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT',
			plannedMinutes,
			activityId: parsed.data.activityId,
			categoryId: parsed.data.categoryId,
			startTime: parsed.data.startTime || null,
			notes: parsed.data.notes
		});
		return { ok: true };
	},

	createCalendarTodo: async ({ locals, request }) => {
		const fd = await request.formData();
		const activityId = String(fd.get('activityId') ?? '').trim();
		if (!activityId) return fail(400, { error: 'Select an activity' });
		const plannedDate = String(fd.get('date') ?? '').trim();
		if (!/^\d{4}-\d{2}-\d{2}$/.test(plannedDate)) {
			return fail(400, { error: 'Invalid date' });
		}

		const parsed = todoSchema.safeParse({
			title: fd.get('title'),
			notes: fd.get('notes') || null,
			estimatedMinutes: fd.get('plannedMinutes') || null,
			plannedDate,
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('startTime') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid todo' });
		}

		const res = await createTodo(locals.user!.id, activityId, parsed.data);
		if (!res.ok) return fail(404, { error: 'Activity not found' });
		return { ok: true };
	},

	updatePlanItem: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const parsed = dailyPlanItemSchema.safeParse({
			date: fd.get('date'),
			title: fd.get('title') ?? '',
			itemType: fd.get('itemType'),
			plannedHours: fd.get('plannedHours') || null,
			plannedMinutes: fd.get('plannedMinutes') || null,
			activityId: fd.get('activityId') || null,
			categoryId: fd.get('categoryId') || null,
			startTime: fd.get('startTime') || null,
			notes: fd.get('notes') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}

		const resolvedMinutes =
			parsed.data.plannedMinutes && parsed.data.plannedMinutes > 0
				? parsed.data.plannedMinutes
				: parsed.data.plannedHours && parsed.data.plannedHours > 0
					? Math.round(parsed.data.plannedHours * 60)
					: null;

		const plannedMinutes =
			parsed.data.itemType === 'WORK_TARGET' ? (resolvedMinutes ?? 60) : resolvedMinutes;

		const res = await updatePlanItem(locals.user!.id, id, {
			date: parsed.data.date,
			title: parsed.data.title,
			itemType: parsed.data.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT',
			plannedMinutes,
			activityId: parsed.data.activityId,
			categoryId: parsed.data.categoryId,
			startTime: parsed.data.startTime || null,
			notes: parsed.data.notes
		});
		if (!res.ok) return fail(404, { error: 'Plan item not found' });
		return { ok: true };
	}
};
