import { and, asc, eq, isNull } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import { getActivitySessionCalibrations } from '#lib/server/services/activity.service.js';
import { getCalendarRangeView } from '#lib/server/services/calendar.service.js';
import { listUnscheduledOpenTodos } from '#lib/server/services/todo.service.js';

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user!;
	const viewParam = url.searchParams.get('view');
	const view: 'month' | 'week' = viewParam === 'month' ? 'month' : 'week';
	const dateParam = url.searchParams.get('date');

	const [calendar, userActivities, userCategories, backlogTodos, calibrations] = await Promise.all([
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
		listUnscheduledOpenTodos(user.id),
		getActivitySessionCalibrations(user.id)
	]);

	return {
		calendar,
		activities: userActivities.map((a) => {
			const cal = calibrations.get(a.id);
			return {
				...a,
				categoryColor: a.categoryColor ?? 'slate',
				historicalAvgMinutes: cal?.averageMinutes ?? null,
				historicalSampleCount: cal?.sampleCount ?? 0
			};
		}),
		categories: userCategories,
		backlogTodos
	};
};
