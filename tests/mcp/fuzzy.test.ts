import { describe, expect, it } from 'bun:test';
import { fuzzyScoreItem } from '../../mcp/fuzzy.js';

describe('MCP fuzzy search scorer', () => {
	it('matches exact, accented, reordered, and typo queries with sensible ranking', () => {
		const exact = fuzzyScoreItem('Palestra', 'Palestra');
		const accent = fuzzyScoreItem('attivita mattutina', 'Attività Mattutina');
		const typo = fuzzyScoreItem('palstra', 'Palestra');
		const reordered = fuzzyScoreItem('mattino routine', 'Routine del Mattino');
		const unrelated = fuzzyScoreItem('dentista', 'Palestra');

		expect(exact).toBe(1);
		expect(accent).toBe(1);
		expect(typo).toBeGreaterThanOrEqual(0.5);
		expect(reordered).toBeGreaterThanOrEqual(0.6);
		expect(unrelated).toBe(0);
	});

	it('avoids false positives on single-letter apostrophe prefixes like "L\'appuntamento"', () => {
		const score = fuzzyScoreItem('lettura', "L'appuntamento");
		expect(score).toBeLessThan(0.35);
	});
});
