import { z } from 'zod';
import { CATEGORY_COLORS } from '#lib/domain/category.js';

export const tagSchema = z.object({
	name: z
		.string()
		.trim()
		.transform((s) => s.replace(/^#+/, '').trim().toLowerCase())
		.refine((s) => s.length >= 1, 'Tag name is required')
		.refine((s) => s.length <= 40, 'Tag name must be 40 characters or less'),
	color: z.enum(CATEGORY_COLORS).default('slate')
});

export const tagNamesListSchema = z
	.array(
		z
			.string()
			.trim()
			.transform((s) => s.replace(/^#+/, '').trim().toLowerCase())
			.refine((s) => s.length >= 1 && s.length <= 40)
	)
	.max(20)
	.default([]);
