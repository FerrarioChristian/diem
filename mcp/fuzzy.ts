import { DEFAULT_FUZZY_THRESHOLD, fuzzyScoreFields, normalizeFuzzyText } from '#lib/utils/fuzzy.js';

/**
 * Normalizes text for accent-, case-, and punctuation-insensitive MCP search.
 */
export function normalizeText(input: string): string {
	return normalizeFuzzyText(input)
		.replace(/[^\p{L}\p{N}\s]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function scoreSingleField(normQuery: string, normField: string): number {
	if (!normQuery || !normField) return 0;
	return fuzzyScoreFields([normField], normQuery, DEFAULT_FUZZY_THRESHOLD);
}

/**
 * Computes a fuzzy relevance score in [0, 1] across a primary title and optional secondary fields,
 * backed by the shared Fuse.js engine in `#lib/utils/fuzzy.js`.
 */
export function fuzzyScoreItem(
	query: string,
	primaryText: string,
	secondaryTexts: Array<string | null | undefined> = []
): number {
	const normQuery = normalizeText(query);
	if (!normQuery) return 0;

	let best = scoreSingleField(normQuery, normalizeText(primaryText));

	for (const sec of secondaryTexts) {
		if (!sec) continue;
		const secScore = scoreSingleField(normQuery, normalizeText(sec)) * 0.78;
		if (secScore > best) best = secScore;
	}

	return Math.round(best * 100) / 100;
}
