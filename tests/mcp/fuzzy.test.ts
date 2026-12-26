import { describe, expect, it } from 'bun:test';
import { fuzzyScoreItem, normalizeText } from '../../mcp/fuzzy.js';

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

	it('matches secondary fields with a lower weight than primary title matches', () => {
		const primary = fuzzyScoreItem('Coding', 'Coding', ['Work']);
		const secondary = fuzzyScoreItem('Coding', 'TimeTrack App', ['Coding', 'SvelteKit']);
		expect(primary).toBe(1);
		expect(secondary).toBeGreaterThan(0.5);
		expect(secondary).toBeLessThan(primary);
	});

	it('handles punctuation, empty queries, and longer Levenshtein edits cleanly', () => {
		expect(normalizeText('  Home-Lab & DevOps!!  ')).toBe('home lab devops');
		expect(fuzzyScoreItem('   ', 'TimeTrack App')).toBe(0);
		expect(fuzzyScoreItem('!!!', 'TimeTrack App')).toBe(0);
		// 2-edit typo on a >= 7 char token ("archtectur" vs "architecture", distance = 2)
		expect(fuzzyScoreItem('archtectur', 'Weekly architecture sync')).toBeGreaterThanOrEqual(0.35);
		// Multi-token partial prefix match
		expect(fuzzyScoreItem('time app', 'TimeTrack App')).toBeGreaterThanOrEqual(0.6);
	});
});
