import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities } from '#lib/server/db/schema.js';
import { routineSchema } from '#lib/schemas/routine.js';
import { listCategoriesWithCounts } from '#lib/server/services/category.service.js';
import { listRoutineGroups } from '#lib/server/services/routine-group.service.js';
import { listTags } from '#lib/server/services/tag.service.js';
import {
	completeRoutine,
	deleteRoutine,
	getRoutineDetails,
	postponeRoutine,
	pullRoutineToToday,
	skipRoutineOccurrence,
	undoLastRoutineCompletion,
	updateRoutine,
	updateRoutineEstimate
} from '#lib/server/services/routine.service.js';
import { resolveActiveDay } from '#lib/domain/day-cycle.js';
import { addDays } from '#lib/utils/date.js';

function parseJsonArray<T>(raw: FormDataEntryValue | null, fallback: T[]): T[] {
	if (!raw || typeof raw !== 'string') return fallback;
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as T[]) : fallback;
	} catch {
		return fallback;
	}
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const user = locals.user!;
	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);
	const [detail, groups, userActivities, userCategories, tags] = await Promise.all([
		getRoutineDetails(user.id, params.id, user.timezone, activeDateStr),
		listRoutineGroups(user.id),
		db
			.select({ id: activities.id, name: activities.name })
			.from(activities)
			.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name)),
		listCategoriesWithCounts(user.id),
		listTags(user.id)
	]);

	if (!detail) {
		throw error(404, 'Routine not found');
	}

	return {
		detail,
		groups,
		activities: userActivities,
		categories: userCategories,
		tags
	};
};

export const actions: Actions = {
	complete: async ({ locals, params, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const rawDur = fd.get('actualDurationSeconds');
		const actualDurationSeconds = rawDur ? Number(rawDur) : null;
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await completeRoutine(user.id, user.timezone, {
			routineId: params.id,
			activeDateStr,
			actualDurationSeconds:
				actualDurationSeconds && Number.isFinite(actualDurationSeconds)
					? actualDurationSeconds
					: null
		});
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	undo: async ({ locals, params }) => {
		const res = await undoLastRoutineCompletion(locals.user!.id, params.id);
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	postpone: async ({ locals, params, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const explicitDate = String(fd.get('untilDate') ?? '').trim();
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const untilDate = /^\d{4}-\d{2}-\d{2}$/.test(explicitDate)
			? explicitDate
			: addDays(activeDateStr, 1);
		const res = await postponeRoutine(user.id, params.id, untilDate);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	skip: async ({ locals, params }) => {
		const user = locals.user!;
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await skipRoutineOccurrence(user.id, params.id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	pullToToday: async ({ locals, params }) => {
		const user = locals.user!;
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await pullRoutineToToday(user.id, params.id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	calibrate: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const mins = Math.max(1, Math.min(360, Math.round(Number(fd.get('estimatedMinutes')))));
		if (!Number.isFinite(mins)) return fail(400, { error: 'Invalid estimate' });
		const res = await updateRoutineEstimate(locals.user!.id, params.id, mins);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	update: async ({ locals, params, request }) => {
		const fd = await request.formData();
		const parsed = routineSchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			groupIds: parseJsonArray<string>(fd.get('groupIds'), []),
			newGroupName: fd.get('newGroupName') || null,
			categoryId: fd.get('categoryId') || null,
			focusLevel: fd.get('focusLevel') || 'LOW',
			timeSlot: fd.get('timeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null,
			estimatedMinutes: fd.get('estimatedMinutes'),
			recurrenceType: fd.get('recurrenceType') || 'DAYS_INTERVAL',
			frequencyDays: fd.get('frequencyDays') || null,
			targetDaysOfWeek: parseJsonArray<number>(fd.get('targetDaysOfWeek'), []),
			activityId: fd.get('activityId') || null,
			checklistItems: parseJsonArray<string>(fd.get('checklistItems'), []),
			tagNames: parseJsonArray<string>(fd.get('tagNames'), [])
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}
		const res = await updateRoutine(locals.user!.id, params.id, parsed.data);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	delete: async ({ locals, params }) => {
		const res = await deleteRoutine(locals.user!.id, params.id);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		throw redirect(303, '/routines');
	}
};
