/**
 * Lightweight, zero-dependency, accent-insensitive fuzzy matching for TimeTrack MCP search.
 */

export function normalizeText(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function levenshtein(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;

	let prev = new Array<number>(b.length + 1);
	let curr = new Array<number>(b.length + 1);
	for (let j = 0; j <= b.length; j++) prev[j] = j;

	for (let i = 1; i <= a.length; i++) {
		curr[0] = i;
		const ca = a.charCodeAt(i - 1);
		for (let j = 1; j <= b.length; j++) {
			const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
			curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
		}
		[prev, curr] = [curr, prev];
	}
	return prev[b.length];
}

function bigramDice(a: string, b: string): number {
	if (a.length < 2 || b.length < 2) return 0;
	const counts = new Map<string, number>();
	for (let i = 0; i < a.length - 1; i++) {
		const bg = a.slice(i, i + 2);
		counts.set(bg, (counts.get(bg) ?? 0) + 1);
	}
	let intersection = 0;
	for (let i = 0; i < b.length - 1; i++) {
		const bg = b.slice(i, i + 2);
		const c = counts.get(bg) ?? 0;
		if (c > 0) {
			intersection++;
			counts.set(bg, c - 1);
		}
	}
	return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

function scoreSingleField(normQuery: string, normField: string): number {
	if (!normQuery || !normField) return 0;
	if (normField === normQuery) return 1.0;
	if (normField.startsWith(normQuery)) return 0.95;
	if (normField.includes(normQuery)) return 0.88;

	const qTokens = normQuery.split(' ').filter(Boolean);
	const fTokens = normField.split(' ').filter(Boolean);

	if (qTokens.length > 0 && fTokens.length > 0) {
		let matchedScoreSum = 0;
		for (const qt of qTokens) {
			let bestTokenScore = 0;
			for (const ft of fTokens) {
				if (ft === qt) {
					bestTokenScore = Math.max(bestTokenScore, 1.0);
				} else if (ft.startsWith(qt)) {
					bestTokenScore = Math.max(bestTokenScore, 0.88);
				} else if (ft.length >= 3 && qt.startsWith(ft)) {
					bestTokenScore = Math.max(bestTokenScore, 0.88 * Math.min(1, ft.length / qt.length));
				} else if (ft.includes(qt)) {
					bestTokenScore = Math.max(bestTokenScore, 0.8);
				} else if (qt.length >= 3 && ft.length >= 3) {
					const dist = levenshtein(qt, ft);
					const maxLen = Math.max(qt.length, ft.length);
					const allowed = maxLen >= 7 ? 2 : 1;
					if (dist <= allowed) {
						bestTokenScore = Math.max(bestTokenScore, 0.72 - dist * 0.08);
					}
				}
			}
			matchedScoreSum += bestTokenScore;
		}
		const avgTokenScore = matchedScoreSum / qTokens.length;
		if (avgTokenScore >= 0.5) {
			return Math.min(0.84, avgTokenScore * 0.84);
		}
	}

	const dice = bigramDice(normQuery, normField);
	if (dice >= 0.45) {
		return dice * 0.65;
	}

	return 0;
}

/**
 * Computes a fuzzy relevance score in [0, 1] across a primary title and optional secondary fields.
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
