import { describe, expect, it } from 'bun:test';
import {
	fuzzyCommandFilter,
	fuzzyFilter,
	fuzzyMatchFields,
	fuzzyScoreFields,
	normalizeFuzzyText,
	type FuzzyKey
} from '#lib/utils/fuzzy.js';

interface SampleItem {
	id: string;
	name: string;
	category: string | null;
	tags: string[];
}

const SAMPLE_ITEMS: SampleItem[] = [
	{ id: '1', name: 'TimeTrack App', category: 'Coding', tags: ['svelte', 'deep work'] },
	{ id: '2', name: 'Morning Stretching', category: 'Health', tags: ['mobility'] },
	{ id: '3', name: 'Attività serale', category: 'Personale', tags: ['caffè', 'lettura'] },
	{ id: '4', name: 'Email & Admin', category: 'Operations', tags: ['inbox'] }
];

const SAMPLE_KEYS: FuzzyKey<SampleItem>[] = [
	{ name: 'name', weight: 2, get: (item) => item.name },
	{ name: 'category', weight: 1, get: (item) => item.category },
	{ name: 'tags', weight: 1, get: (item) => item.tags }
];

describe('normalizeFuzzyText', () => {
	it('folds diacritics, lowercases, and collapses whitespace', () => {
		expect(normalizeFuzzyText('  Attività   serale  ')).toBe('attivita serale');
		expect(normalizeFuzzyText('Caffè Étude Über')).toBe('caffe etude uber');
	});
});

describe('fuzzyFilter', () => {
	it('returns all items unchanged when query is empty or whitespace', () => {
		expect(fuzzyFilter(SAMPLE_ITEMS, '', { keys: SAMPLE_KEYS })).toEqual(SAMPLE_ITEMS);
		expect(fuzzyFilter(SAMPLE_ITEMS, '   ', { keys: SAMPLE_KEYS })).toEqual(SAMPLE_ITEMS);
	});

	it('tolerates typos in single-word queries', () => {
		expect(fuzzyFilter(SAMPLE_ITEMS, 'timtrak', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'1'
		]);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'strtching', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'2'
		]);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'codng', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'1'
		]);
	});

	it('matches across diacritics and accents', () => {
		expect(fuzzyFilter(SAMPLE_ITEMS, 'attivita', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'3'
		]);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'caffe', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'3'
		]);
	});

	it('supports multi-word AND queries spanning different fields with typos', () => {
		expect(
			fuzzyFilter(SAMPLE_ITEMS, 'timtrak codng', { keys: SAMPLE_KEYS }).map((i) => i.id)
		).toEqual(['1']);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'morn mobil', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual(
			['2']
		);
		expect(
			fuzzyFilter(SAMPLE_ITEMS, 'timtrak health', { keys: SAMPLE_KEYS }).map((i) => i.id)
		).toEqual([]);
	});

	it('handles 1-char queries via exact substring matching', () => {
		const ids = fuzzyFilter(SAMPLE_ITEMS, 'e', { keys: SAMPLE_KEYS }).map((i) => i.id);
		expect(ids).toEqual(['1', '2', '3', '4']);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'z', { keys: SAMPLE_KEYS })).toEqual([]);
	});

	it('rejects non-matching gibberish without false positives', () => {
		expect(fuzzyFilter(SAMPLE_ITEMS, 'zzzxyz', { keys: SAMPLE_KEYS })).toEqual([]);
		expect(fuzzyFilter(SAMPLE_ITEMS, 'qqq', { keys: SAMPLE_KEYS })).toEqual([]);
	});

	it('preserves original item order when preserveOrder is true', () => {
		const ordered: SampleItem[] = [
			{ id: 'early', name: 'Deep Coding Review', category: 'Work', tags: [] },
			{ id: 'late', name: 'Coding', category: 'Work', tags: [] }
		];
		// Default ranks exact title match ("Coding") first
		expect(fuzzyFilter(ordered, 'coding', { keys: SAMPLE_KEYS }).map((i) => i.id)).toEqual([
			'late',
			'early'
		]);
		// preserveOrder keeps chronological order
		expect(
			fuzzyFilter(ordered, 'coding', { keys: SAMPLE_KEYS, preserveOrder: true }).map((i) => i.id)
		).toEqual(['early', 'late']);
	});
});

describe('fuzzyScoreFields & fuzzyCommandFilter', () => {
	it('ranks exact > prefix > substring > fuzzy typo > no match', () => {
		const exact = fuzzyScoreFields(['Coding'], 'coding');
		const prefix = fuzzyScoreFields(['Coding Review'], 'coding');
		const substring = fuzzyScoreFields(['Deep Coding Session'], 'coding');
		const typo = fuzzyScoreFields(['Coding'], 'codng');
		const miss = fuzzyScoreFields(['Health'], 'codng');

		expect(exact).toBe(1);
		expect(prefix).toBeLessThan(exact);
		expect(substring).toBeLessThan(prefix);
		expect(typo).toBeLessThan(substring);
		expect(typo).toBeGreaterThan(0);
		expect(miss).toBe(0);
	});

	it('supports multi-token queries with typos in fuzzyMatchFields', () => {
		expect(fuzzyMatchFields(['Europe/Rome', 'Europe Rome'], 'europ rome')).toBe(true);
		expect(fuzzyMatchFields(['Asia/Tokyo'], 'tokio')).toBe(true);
		expect(fuzzyMatchFields(['Africa/Brazzaville'], 'zzz')).toBe(false);
	});

	it('ignores opaque UUID values when keywords are passed to fuzzyCommandFilter', () => {
		const uuid = 'a1b2c3d4-e5f6-4789-abcd-ef0123456789';
		expect(fuzzyCommandFilter(uuid, 'a1b2', ['Coding'])).toBe(0);
		expect(fuzzyCommandFilter(uuid, 'codng', ['Coding'])).toBeGreaterThan(0);
	});

	it('matches non-UUID command values directly when keywords are omitted', () => {
		expect(fuzzyCommandFilter('activity TimeTrack App Coding', 'timtrak')).toBeGreaterThan(0);
		expect(fuzzyCommandFilter('activity TimeTrack App Coding', 'zzzz')).toBe(0);
	});
});
