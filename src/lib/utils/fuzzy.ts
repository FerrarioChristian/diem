import Fuse, { type Expression, type FuseOptionKeyObject } from 'fuse.js';

/**
 * Default Fuse.js match threshold tuned for short productivity titles (activities,
 * routines, todos, tags, commands).
 *
 * At 0.32:
 * - 1–3 char tokens require exact matches (avoids noisy false positives like "zzz" -> "Brazzaville")
 * - 4–5 char tokens tolerate 1 typo (e.g. "codng" -> "Coding", "tokio" -> "Tokyo")
 * - 6+ char tokens tolerate 1–2 typos (e.g. "timtrak" -> "TimeTrack", "strtching" -> "Stretching")
 */
export const DEFAULT_FUZZY_THRESHOLD = 0.32;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FuzzyKey<T> {
	name: string;
	weight?: number;
	get: (item: T) => string | ReadonlyArray<string | null | undefined> | null | undefined;
}

export interface FuzzyFilterOptions<T> {
	keys: ReadonlyArray<FuzzyKey<T>>;
	threshold?: number;
	/**
	 * When true, keeps matched items in their original array order instead of sorting by
	 * relevance score. Use for chronologically ordered agendas (Today, Tomorrow, Calendar).
	 */
	preserveOrder?: boolean;
}

/**
 * Normalizes text for accent- and case-insensitive fuzzy search.
 * Folds combining diacritical marks (e.g. "Attività" -> "attivita", "Caffè" -> "caffe").
 */
export function normalizeFuzzyText(raw: string): string {
	return raw
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

function extractNormalizedKeyValue<T>(item: T, key: FuzzyKey<T>): string | string[] {
	const value = key.get(item);
	if (value == null) return '';
	if (typeof value === 'string') return normalizeFuzzyText(value);
	const out: string[] = [];
	for (const entry of value) {
		if (!entry) continue;
		const normalized = normalizeFuzzyText(entry);
		if (normalized) out.push(normalized);
	}
	return out;
}

function getNormalizedItemText<T>(item: T, keys: ReadonlyArray<FuzzyKey<T>>): string {
	const parts: string[] = [];
	for (const key of keys) {
		const val = extractNormalizedKeyValue(item, key);
		if (typeof val === 'string') {
			if (val) parts.push(val);
		} else if (val.length > 0) {
			parts.push(val.join(' '));
		}
	}
	return parts.join(' ');
}

/**
 * Filters a list of items using Fuse.js with accent folding and multi-word AND matching
 * across weighted keys.
 */
export function fuzzyFilter<T>(
	items: readonly T[],
	rawQuery: string,
	options: FuzzyFilterOptions<T>
): T[] {
	const normalizedQuery = normalizeFuzzyText(rawQuery);
	if (!normalizedQuery || items.length === 0) return [...items];

	const tokens = normalizedQuery.split(' ').filter(Boolean);
	const shortTokens = tokens.filter((t) => t.length < 2);
	const fuzzyTokens = tokens.filter((t) => t.length >= 2);

	// Pure 1-char query: exact accent/case-insensitive substring match preserves predictable UX.
	if (fuzzyTokens.length === 0) {
		return items.filter((item) => {
			const hay = getNormalizedItemText(item, options.keys);
			return shortTokens.every((token) => hay.includes(token));
		});
	}

	const fuseKeys: FuseOptionKeyObject<T>[] = options.keys.map((key) => ({
		name: key.name,
		weight: key.weight ?? 1,
		getFn: (item) => extractNormalizedKeyValue(item, key)
	}));

	const fuse = new Fuse(items, {
		keys: fuseKeys,
		threshold: options.threshold ?? DEFAULT_FUZZY_THRESHOLD,
		ignoreLocation: true,
		includeScore: true,
		minMatchCharLength: 1
	});

	const searchQuery: string | Expression =
		fuzzyTokens.length === 1
			? fuzzyTokens[0]
			: {
					$and: fuzzyTokens.map((token) => ({
						$or: options.keys.map((key) => ({ [key.name]: token }))
					}))
				};

	let results = fuse.search(searchQuery);

	if (shortTokens.length > 0) {
		results = results.filter((res) => {
			const hay = getNormalizedItemText(res.item, options.keys);
			return shortTokens.every((token) => hay.includes(token));
		});
	}

	if (options.preserveOrder) {
		const matchedIndices = new Set(results.map((r) => r.refIndex));
		return items.filter((_, idx) => matchedIndices.has(idx));
	}

	return results.map((r) => r.item);
}

/**
 * Scores a set of candidate strings against a search query, returning a score in [0, 1]
 * where 1 is an exact match and 0 is no match.
 *
 * Uses fast-path exact/prefix/substring tiers before invoking Fuse.js so exact matches
 * always rank above typo matches and large lists (e.g. 400+ IANA timezones) stay snappy.
 */
export function fuzzyScoreFields(
	fields: ReadonlyArray<string | null | undefined>,
	rawQuery: string,
	threshold: number = DEFAULT_FUZZY_THRESHOLD
): number {
	const normalizedQuery = normalizeFuzzyText(rawQuery);
	if (!normalizedQuery) return 1;

	const normalizedFields: string[] = [];
	for (const field of fields) {
		if (!field) continue;
		const norm = normalizeFuzzyText(field);
		if (norm) normalizedFields.push(norm);
	}
	if (normalizedFields.length === 0) return 0;

	// Tier 1 & 2: Exact or prefix match on any field
	for (const field of normalizedFields) {
		if (field === normalizedQuery) return 1;
		if (field.startsWith(normalizedQuery)) return 0.95;
	}

	// Tier 3: Full-phrase substring match
	const joined = normalizedFields.join(' ');
	if (joined.includes(normalizedQuery)) return 0.9;

	// Tier 4: All tokens present as exact substrings across fields
	const tokens = normalizedQuery.split(' ').filter(Boolean);
	if (tokens.length > 1 && tokens.every((token) => joined.includes(token))) {
		return 0.85;
	}

	// Single-char queries do not use fuzzy edit distance
	if (normalizedQuery.length < 2) return 0;

	// Tier 5: Fuse.js typo-tolerant matching per token
	const fuse = new Fuse(normalizedFields, {
		threshold,
		ignoreLocation: true,
		includeScore: true,
		minMatchCharLength: 1
	});

	if (tokens.length === 1) {
		const res = fuse.search(tokens[0]);
		if (res.length === 0) return 0;
		const fuseScore = res[0].score ?? 1;
		return Math.max(0.05, Math.min(0.8, (1 - fuseScore) * 0.8));
	}

	let totalFuseScore = 0;
	let fuzzyCount = 0;
	for (const token of tokens) {
		if (token.length < 2) {
			if (!joined.includes(token)) return 0;
			continue;
		}
		if (joined.includes(token)) {
			// Exact substring match for this token contributes 0 penalty
			fuzzyCount += 1;
			continue;
		}
		const res = fuse.search(token);
		if (res.length === 0) return 0;
		totalFuseScore += res[0].score ?? 0.5;
		fuzzyCount += 1;
	}

	const avgScore = fuzzyCount > 0 ? totalFuseScore / fuzzyCount : 0;
	return Math.max(0.05, Math.min(0.8, (1 - avgScore) * 0.8));
}

/**
 * Boolean predicate convenience wrapper around `fuzzyScoreFields`.
 */
export function fuzzyMatchFields(
	fields: ReadonlyArray<string | null | undefined>,
	rawQuery: string,
	threshold: number = DEFAULT_FUZZY_THRESHOLD
): boolean {
	return fuzzyScoreFields(fields, rawQuery, threshold) > 0;
}

/**
 * Custom `filter` function for `bits-ui` `<Command.Root>` / `<Command.Dialog>`
 * (used by CommandPalette, Combobox, and TagPicker).
 *
 * When `keywords` are provided, avoids fuzzy-matching opaque UUID `value`s so only
 * human-readable labels and keywords participate in search.
 */
export function fuzzyCommandFilter(value: string, search: string, keywords?: string[]): number {
	const candidates: string[] = [];
	if (keywords && keywords.length > 0) {
		candidates.push(...keywords);
		if (value && !UUID_RE.test(value)) {
			candidates.push(value);
		}
	} else if (value) {
		candidates.push(value);
	}
	return fuzzyScoreFields(candidates, search);
}
