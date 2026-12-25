import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { activitySchema } from '#lib/schemas/activity.js';
import {
	createActivity,
	deleteActivity,
	listActivitiesWithSummary,
	updateActivity
} from '#lib/server/services/activity.service.js';
import { listCategoriesWithCounts } from '#lib/server/services/category.service.js';
import { listTags } from '#lib/server/services/tag.service.js';

function parseTagNames(raw: FormDataEntryValue | null): string[] {
	if (!raw || typeof raw !== 'string') return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
	} catch {
		return [];
	}
}

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	const [activities, categories, tags] = await Promise.all([
		listActivitiesWithSummary(user.id, user.timezone),
		listCategoriesWithCounts(user.id),
		listTags(user.id)
	]);

	return { activities, categories, tags };
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const fd = await request.formData();
		const parsed = activitySchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			categoryId: fd.get('categoryId') || null,
			newCategoryName: fd.get('newCategoryName') || null,
			focusLevel: fd.get('focusLevel') || 'HIGH',
			defaultEstimatedMinutes: fd.get('defaultEstimatedMinutes') || null,
			tagNames: parseTagNames(fd.get('tagNames'))
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}
		await createActivity(locals.user!.id, parsed.data);
		return { ok: true };
	},

	update: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		if (!id) return fail(400, { error: 'Missing ID' });

		const parsed = activitySchema.safeParse({
			name: fd.get('name'),
			description: fd.get('description') || null,
			categoryId: fd.get('categoryId') || null,
			newCategoryName: fd.get('newCategoryName') || null,
			focusLevel: fd.get('focusLevel') || 'HIGH',
			defaultEstimatedMinutes: fd.get('defaultEstimatedMinutes') || null,
			tagNames: parseTagNames(fd.get('tagNames'))
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? 'Invalid input' });
		}
		const res = await updateActivity(locals.user!.id, id, parsed.data);
		if (!res.ok) return fail(404, { error: 'Activity not found' });
		return { ok: true };
	},

	delete: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		const res = await deleteActivity(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: 'Activity not found' });
		return { ok: true };
	}
};
