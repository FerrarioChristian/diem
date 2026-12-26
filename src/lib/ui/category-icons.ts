import * as m from '#lib/paraglide/messages.js';
import {
	CATEGORY_ICON_KEYS,
	normalizeCategoryIcon,
	type CategoryIconKey
} from '#lib/domain/category.js';

export { CATEGORY_ICON_KEYS, normalizeCategoryIcon, type CategoryIconKey };

export interface CategoryIconMeta {
	key: CategoryIconKey;
	label: string;
}

export const CATEGORY_ICONS: readonly CategoryIconMeta[] = [
	{
		key: 'folder',
		get label() {
			return m.icon_folder();
		}
	},
	{
		key: 'code',
		get label() {
			return m.icon_code();
		}
	},
	{
		key: 'briefcase',
		get label() {
			return m.icon_work();
		}
	},
	{
		key: 'book-open',
		get label() {
			return m.icon_study();
		}
	},
	{
		key: 'dumbbell',
		get label() {
			return m.icon_fitness();
		}
	},
	{
		key: 'heart',
		get label() {
			return m.icon_health();
		}
	},
	{
		key: 'home',
		get label() {
			return m.icon_home();
		}
	},
	{
		key: 'utensils',
		get label() {
			return m.icon_food();
		}
	},
	{
		key: 'shopping-bag',
		get label() {
			return m.icon_errands();
		}
	},
	{
		key: 'music',
		get label() {
			return m.icon_music();
		}
	},
	{
		key: 'camera',
		get label() {
			return m.icon_photo();
		}
	},
	{
		key: 'gamepad-2',
		get label() {
			return m.icon_gaming();
		}
	},
	{
		key: 'palette',
		get label() {
			return m.icon_creative();
		}
	},
	{
		key: 'wrench',
		get label() {
			return m.icon_tools();
		}
	},
	{
		key: 'plane',
		get label() {
			return m.icon_travel();
		}
	},
	{
		key: 'sparkles',
		get label() {
			return m.icon_personal();
		}
	}
];
