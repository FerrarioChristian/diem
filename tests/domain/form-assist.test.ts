import { describe, expect, test } from 'bun:test';
import {
	applyFormAssistGate,
	buildFormAssistQuestionSpec,
	type FormAssistCategoryOption
} from '#lib/domain/ai/form-assist.js';
import { aiSuggestFieldsRequestSchema } from '#lib/schemas/ai.js';

const SAMPLE_CATEGORIES: FormAssistCategoryOption[] = [
	{ id: 'cat-coding', name: 'Coding', sampleActivities: ['TimeTrack App', 'Home-Lab & DevOps'] },
	{ id: 'cat-health', name: 'Health & Fitness', sampleActivities: ['Workout & Mobility'] }
];

describe('aiSuggestFieldsRequestSchema', () => {
	test('accepts valid trimmed title, optional description, and defaults target to activity', () => {
		const res = aiSuggestFieldsRequestSchema.safeParse({
			title: '  Fix OAuth bug  ',
			description: '  '
		});
		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.target).toBe('activity');
			expect(res.data.title).toBe('Fix OAuth bug');
			expect(res.data.description).toBeUndefined();
		}
	});

	test('accepts routine target', () => {
		const res = aiSuggestFieldsRequestSchema.safeParse({
			target: 'routine',
			title: 'Process Daily Emails'
		});
		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.target).toBe('routine');
		}
	});

	test('rejects title shorter than 2 characters', () => {
		const res = aiSuggestFieldsRequestSchema.safeParse({ title: 'a' });
		expect(res.success).toBe(false);
	});
});

describe('buildFormAssistQuestionSpec', () => {
	test('builds choice (category), score (focus), and score (estimated_minutes) for activity', () => {
		const spec = buildFormAssistQuestionSpec(
			{ target: 'activity', title: 'Refactor Drizzle queries', description: 'Optimize today page' },
			SAMPLE_CATEGORIES
		);

		expect(spec.input).toContain('Activity title: "Refactor Drizzle queries"');
		expect(spec.questions.focus_level?.type).toBe('score');
		expect(spec.questions.estimated_minutes?.type).toBe('score');
		if (spec.questions.estimated_minutes?.type === 'score') {
			expect(spec.questions.estimated_minutes.levelLabels).toEqual([
				'15',
				'30',
				'45',
				'60',
				'90',
				'120'
			]);
		}
		expect(spec.questions.category?.type).toBe('choice');
	});

	test('uses shorter routine duration rubric for routine target', () => {
		const spec = buildFormAssistQuestionSpec(
			{ target: 'routine', title: 'Take morning vitamins' },
			SAMPLE_CATEGORIES
		);

		expect(spec.input).toContain('Recurring routine title: "Take morning vitamins"');
		if (spec.questions.estimated_minutes?.type === 'score') {
			expect(spec.questions.estimated_minutes.levelLabels).toEqual(['5', '15', '30', '45', '60']);
		}
	});
});

describe('applyFormAssistGate', () => {
	test('returns top category, focus level, and estimated minutes', () => {
		const result = applyFormAssistGate(
			{
				category: { id: 'category', type: 'choice', selected: 'cat-coding', confidence: 0.91 },
				focus_level: {
					id: 'focus_level',
					type: 'score',
					selected: 'HIGH',
					confidence: 0.88,
					numericValue: 1.9
				},
				estimated_minutes: {
					id: 'estimated_minutes',
					type: 'score',
					selected: '90',
					confidence: 0.72,
					numericValue: 4.1
				}
			},
			SAMPLE_CATEGORIES
		);

		expect(result.status).toBe('suggest');
		expect(result.categoryId).toBe('cat-coding');
		expect(result.categoryName).toBe('Coding');
		expect(result.focusLevel).toBe('HIGH');
		expect(result.estimatedMinutes).toBe(90);
	});

	test('returns null category when model picks "none" while still suggesting focus and minutes', () => {
		const result = applyFormAssistGate(
			{
				category: { id: 'category', type: 'choice', selected: 'none', confidence: 0.7 },
				focus_level: { id: 'focus_level', type: 'score', selected: 'MEDIUM', confidence: 0.75 },
				estimated_minutes: {
					id: 'estimated_minutes',
					type: 'score',
					selected: '30',
					confidence: 0.65
				}
			},
			SAMPLE_CATEGORIES
		);

		expect(result.status).toBe('suggest');
		expect(result.categoryId).toBeNull();
		expect(result.focusLevel).toBe('MEDIUM');
		expect(result.estimatedMinutes).toBe(30);
	});
});
