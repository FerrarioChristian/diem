import { fail } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db/index.js';
import { activities } from '#lib/server/db/schema.js';
import { routineGroupSchema, routineSchema } from '#lib/schemas/routine.js';
import { listCategoriesWithCounts } from '#lib/server/services/category.service.js';
import {
	createRoutineGroup,
	deleteRoutineGroup,
	updateRoutineGroup
} from '#lib/server/services/routine-group.service.js';
import {
	completeRoutine,
	createRoutine,
	deleteRoutine,
	getRoutinesPageData,
	postponeRoutine,
	pullRoutineToToday,
	skipRoutineOccurrence,
	undoLastRoutineCompletion,
	updateRoutine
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

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user!;
	const dayCycle = resolveActiveDay(new Date(), user.timezone, user.wakeTime, user.bedTime);
	const [pageData, userActivities, userCategories] = await Promise.all([
		getRoutinesPageData(user.id, user.timezone, {
			activeDateStr: dayCycle.activeDateStr,
			rolloverMinutes: dayCycle.rolloverMinutes
		}),
		db
			.select({ id: activities.id, name: activities.name })
			.from(activities)
			.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name)),
		listCategoriesWithCounts(user.id)
	]);

	const tabParam = url.searchParams.get('tab');
	const initialTab =
		tabParam === 'all' || tabParam === 'stats' || tabParam === 'today' ? tabParam : 'today';

	return {
		...pageData,
		activities: userActivities,
		categories: userCategories,
		initialTab
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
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

		await createRoutine(locals.user!.id, parsed.data);
		return { ok: true };
	},

	update: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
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

		const res = await updateRoutine(locals.user!.id, id, parsed.data);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	delete: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await deleteRoutine(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	complete: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const rawDur = fd.get('actualDurationSeconds');
		const actualDurationSeconds = rawDur ? Number(rawDur) : null;
		const notes = fd.get('notes') ? String(fd.get('notes')) : null;
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);

		const res = await completeRoutine(user.id, user.timezone, {
			routineId: id,
			activeDateStr,
			actualDurationSeconds:
				actualDurationSeconds && Number.isFinite(actualDurationSeconds)
					? actualDurationSeconds
					: null,
			notes
		});
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	undo: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await undoLastRoutineCompletion(locals.user!.id, id);
		if (!res.ok) return fail(400, { error: res.error });
		return { ok: true };
	},

	postpone: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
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

		const res = await postponeRoutine(user.id, id, untilDate);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	skip: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await skipRoutineOccurrence(user.id, id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	pullToToday: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const { activeDateStr } = resolveActiveDay(
			new Date(),
			user.timezone,
			user.wakeTime,
			user.bedTime
		);
		const res = await pullRoutineToToday(user.id, id, user.timezone, activeDateStr);
		if (!res.ok) return fail(404, { error: 'Routine not found' });
		return { ok: true };
	},

	createGroup: async ({ locals, request }) => {
		const fd = await request.formData();
		const parsed = routineGroupSchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			categoryId: fd.get('categoryId') || null,
			defaultTimeSlot: fd.get('defaultTimeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}
		const res = await createRoutineGroup(locals.user!.id, parsed.data);
		if (!res.ok) return fail(409, { error: 'A routine group with this name already exists' });
		return { ok: true };
	},

	updateGroup: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const parsed = routineGroupSchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			categoryId: fd.get('categoryId') || null,
			defaultTimeSlot: fd.get('defaultTimeSlot') || 'FLEXIBLE',
			preferredTime: fd.get('preferredTime') || null
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}
		const res = await updateRoutineGroup(locals.user!.id, id, parsed.data);
		if (!res.ok) {
			return fail(res.error === 'DUPLICATE_NAME' ? 409 : 404, {
				error:
					res.error === 'DUPLICATE_NAME'
						? 'A routine group with this name already exists'
						: 'Routine group not found'
			});
		}
		return { ok: true };
	},

	deleteGroup: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const reassignToGroupId = String(fd.get('reassignToGroupId') ?? '').trim() || null;
		const res = await deleteRoutineGroup(locals.user!.id, id, reassignToGroupId);
		if (!res.ok) return fail(400, { error: 'Could not delete routine group' });
		return { ok: true };
	}
};
