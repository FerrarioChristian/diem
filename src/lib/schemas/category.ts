import { z } from 'zod';
import { CATEGORY_COLORS, CATEGORY_ICON_KEYS } from '#lib/domain/category.js';

export const categorySchema = z.object({
	name: z.string().trim().min(1, 'Category name is required').max(60, 'Max 60 characters'),
	color: z.enum(CATEGORY_COLORS).default('blue'),
	icon: z.enum(CATEGORY_ICON_KEYS).default('folder')
});

export type CategoryInput = z.infer<typeof categorySchema>;
