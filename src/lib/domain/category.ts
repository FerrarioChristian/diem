export const CATEGORY_COLORS = [
	'blue',
	'indigo',
	'violet',
	'cyan',
	'teal',
	'emerald',
	'sky',
	'slate'
] as const;

export type CategoryColor = (typeof CATEGORY_COLORS)[number];

export const CATEGORY_ICON_KEYS = [
	'folder',
	'code',
	'briefcase',
	'book-open',
	'dumbbell',
	'heart',
	'home',
	'utensils',
	'shopping-bag',
	'music',
	'camera',
	'gamepad-2',
	'palette',
	'wrench',
	'plane',
	'sparkles'
] as const;

export type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number];

export function normalizeCategoryIcon(icon: string | null | undefined): CategoryIconKey {
	if (icon && (CATEGORY_ICON_KEYS as readonly string[]).includes(icon)) {
		return icon as CategoryIconKey;
	}
	return 'folder';
}
