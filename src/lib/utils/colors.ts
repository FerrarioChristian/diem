import * as m from '#lib/paraglide/messages.js';
import { CATEGORY_COLORS, type CategoryColor } from '#lib/domain/category.js';

export { CATEGORY_COLORS, type CategoryColor };

export interface CategoryColorToken {
	key: string;
	label: string;
	dotClass: string;
	textClass: string;
	badgeClass: string;
	hex: string;
}

export const CATEGORY_COLOR_MAP: Record<CategoryColor, CategoryColorToken> = {
	blue: {
		key: 'blue',
		get label() {
			return m.color_blue();
		},
		dotClass: 'bg-blue-500',
		textClass: 'text-blue-600 dark:text-blue-400',
		badgeClass:
			'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60',
		hex: '#3b82f6'
	},
	indigo: {
		key: 'indigo',
		get label() {
			return m.color_indigo();
		},
		dotClass: 'bg-indigo-500',
		textClass: 'text-indigo-600 dark:text-indigo-400',
		badgeClass:
			'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
		hex: '#6366f1'
	},
	violet: {
		key: 'violet',
		get label() {
			return m.color_violet();
		},
		dotClass: 'bg-violet-500',
		textClass: 'text-violet-600 dark:text-violet-400',
		badgeClass:
			'bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/60',
		hex: '#8b5cf6'
	},
	cyan: {
		key: 'cyan',
		get label() {
			return m.color_cyan();
		},
		dotClass: 'bg-cyan-500',
		textClass: 'text-cyan-600 dark:text-cyan-400',
		badgeClass:
			'bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/60',
		hex: '#06b6d4'
	},
	teal: {
		key: 'teal',
		get label() {
			return m.color_teal();
		},
		dotClass: 'bg-teal-500',
		textClass: 'text-teal-600 dark:text-teal-400',
		badgeClass:
			'bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60',
		hex: '#14b8a6'
	},
	emerald: {
		key: 'emerald',
		get label() {
			return m.color_emerald();
		},
		dotClass: 'bg-emerald-500',
		textClass: 'text-emerald-600 dark:text-emerald-400',
		badgeClass:
			'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
		hex: '#10b981'
	},
	sky: {
		key: 'sky',
		get label() {
			return m.color_sky();
		},
		dotClass: 'bg-sky-500',
		textClass: 'text-sky-600 dark:text-sky-400',
		badgeClass:
			'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
		hex: '#0ea5e9'
	},
	slate: {
		key: 'slate',
		get label() {
			return m.color_slate();
		},
		dotClass: 'bg-slate-500',
		textClass: 'text-slate-600 dark:text-slate-400',
		badgeClass:
			'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700/60',
		hex: '#64748b'
	}
};

const LEGACY_CATEGORY_COLORS: Record<string, CategoryColorToken> = {
	amber: {
		key: 'amber',
		get label() {
			return m.color_amber();
		},
		dotClass: 'bg-amber-500',
		textClass: 'text-amber-600 dark:text-amber-400',
		badgeClass:
			'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
		hex: '#f59e0b'
	},
	rose: {
		key: 'rose',
		get label() {
			return m.color_rose();
		},
		dotClass: 'bg-rose-500',
		textClass: 'text-rose-600 dark:text-rose-400',
		badgeClass:
			'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
		hex: '#f43f5e'
	},
	orange: {
		key: 'orange',
		get label() {
			return m.color_orange();
		},
		dotClass: 'bg-orange-500',
		textClass: 'text-orange-600 dark:text-orange-400',
		badgeClass:
			'bg-orange-50 text-orange-700 border-orange-200/80 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60',
		hex: '#f97316'
	}
};

export function getCategoryColor(color: string | null | undefined): CategoryColorToken {
	if (color && color in CATEGORY_COLOR_MAP) {
		return CATEGORY_COLOR_MAP[color as CategoryColor];
	}
	if (color && color in LEGACY_CATEGORY_COLORS) {
		return LEGACY_CATEGORY_COLORS[color];
	}
	return CATEGORY_COLOR_MAP.slate;
}
