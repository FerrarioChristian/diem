import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { categorySchema } from '#lib/schemas/category.js';
import { tagSchema } from '#lib/schemas/tag.js';
import {
	createCategory,
	deleteCategory,
	listCategoriesWithCounts,
	updateCategory
} from '#lib/server/services/category.service.js';
import {
	createTag,
	deleteTag,
	listTagsWithCounts,
	updateTag
} from '#lib/server/services/tag.service.js';
import * as m from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ locals }) => {
	const userId = locals.user!.id;
	const [categories, tags] = await Promise.all([
		listCategoriesWithCounts(userId),
		listTagsWithCounts(userId)
	]);
	return { categories, tags };
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const formData = await request.formData();
		const parsed = categorySchema.safeParse({
			name: formData.get('name'),
			color: formData.get('color') || 'blue',
			icon: formData.get('icon') || 'folder'
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await createCategory(locals.user!.id, parsed.data);
		if (!res.ok) {
			return fail(409, { error: m.form_error_category_duplicate() });
		}
		return { ok: true };
	},

	update: async ({ locals, request }) => {
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');
		if (!id) return fail(400, { error: m.form_error_missing_id() });

		const parsed = categorySchema.safeParse({
			name: formData.get('name'),
			color: formData.get('color') || 'blue',
			icon: formData.get('icon') || 'folder'
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}

		const res = await updateCategory(locals.user!.id, id, parsed.data);
		if (!res.ok) {
			return fail(res.error === 'DUPLICATE' ? 409 : 404, {
				error:
					res.error === 'DUPLICATE'
						? m.form_error_category_duplicate()
						: m.form_error_category_not_found()
			});
		}
		return { ok: true };
	},

	delete: async ({ locals, request }) => {
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');
		if (!id) return fail(400, { error: m.form_error_missing_id() });

		const res = await deleteCategory(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: m.form_error_category_not_found() });
		return { ok: true };
	},

	createTag: async ({ locals, request }) => {
		const fd = await request.formData();
		const parsed = tagSchema.safeParse({
			name: fd.get('name'),
			color: fd.get('color') || 'slate'
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await createTag(locals.user!.id, parsed.data);
		if (!res.ok) return fail(409, { error: m.form_error_tag_duplicate() });
		return { ok: true };
	},

	updateTag: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		if (!id) return fail(400, { error: m.form_error_missing_id() });
		const parsed = tagSchema.safeParse({
			name: fd.get('name'),
			color: fd.get('color') || 'slate'
		});
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input() });
		}
		const res = await updateTag(locals.user!.id, id, parsed.data);
		if (!res.ok) {
			return fail(res.error === 'DUPLICATE' ? 409 : 404, {
				error:
					res.error === 'DUPLICATE' ? m.form_error_tag_duplicate() : m.form_error_tag_not_found()
			});
		}
		return { ok: true };
	},

	deleteTag: async ({ locals, request }) => {
		const fd = await request.formData();
		const id = String(fd.get('id') ?? '');
		if (!id) return fail(400, { error: m.form_error_missing_id() });
		const res = await deleteTag(locals.user!.id, id);
		if (!res.ok) return fail(404, { error: m.form_error_tag_not_found() });
		return { ok: true };
	}
};
