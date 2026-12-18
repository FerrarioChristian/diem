import type { FocusLevel } from '#lib/utils/focus.js';

export type FormAssistTarget = 'activity' | 'routine';

export interface FormAssistCategoryOption {
	id: string;
	name: string;
	sampleActivities: string[];
}

export interface DecisionChoiceQuestion {
	type: 'choice';
	instructions: string;
	criteria: Record<string, string>;
}

export interface DecisionNoulQuestion {
	type: 'noul';
	instructions: string;
	criteria?: {
		trueDescription?: string;
		falseDescription?: string;
	};
}

export interface DecisionScoreQuestion {
	type: 'score';
	instructions: string;
	criteria: string[];
	levelLabels?: string[];
}

export type DecisionQuestion =
	DecisionChoiceQuestion | DecisionNoulQuestion | DecisionScoreQuestion;

export interface DecisionQuestionAnswer {
	id: string;
	type: 'choice' | 'noul' | 'score';
	selected: string;
	confidence: number;
	numericValue?: number;
}

export interface FormAssistQuestionSpec {
	input: string;
	questions: Record<string, DecisionQuestion>;
}

export interface FormAssistDecisionResult {
	status: 'suggest' | 'abstain';
	categoryId: string | null;
	categoryName: string | null;
	categoryConfidence: number;
	focusLevel: FocusLevel | null;
	focusConfidence: number;
	estimatedMinutes: number | null;
	estimatedMinutesConfidence: number;
}

const FOCUS_LEVEL_LABELS: FocusLevel[] = ['LOW', 'MEDIUM', 'HIGH'];

const DURATION_RUBRIC: Record<FormAssistTarget, { labels: string[]; criteria: string[] }> = {
	activity: {
		labels: ['15', '30', '45', '60', '90', '120'],
		criteria: [
			'15 minutes — Very short check-in or micro-task.',
			'30 minutes — Quick session, chores, or short exercise.',
			'45 minutes — Standard focused session, reading, or workout.',
			'60 minutes — Solid 1-hour work or study block.',
			'90 minutes — Deep work or full engineering/project session.',
			'120 minutes — Extended 2-hour deep-work block.'
		]
	},
	routine: {
		labels: ['5', '15', '30', '45', '60'],
		criteria: [
			'5 minutes — Micro-habit, quick reset, taking supplements, or brief check.',
			'15 minutes — Short daily routine, email triage, or quick mobility.',
			'30 minutes — Standard routine such as tidying up or a short workout.',
			'45 minutes — Longer routine such as cooking dinner or a full session.',
			'60 minutes — Extended 1-hour recurring routine.'
		]
	}
};

function isFocusLevel(value: string | undefined): value is FocusLevel {
	return value === 'LOW' || value === 'MEDIUM' || value === 'HIGH';
}

function parseMinutesLabel(value: string | undefined): number | null {
	if (!value) return null;
	const parsed = Number(value);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Pure domain builder: translates an activity/routine title + the user's real categories
 * into parallel Decision Model questions (`category` choice + `focus_level` score + `estimated_minutes` score).
 */
export function buildFormAssistQuestionSpec(
	params: { target?: FormAssistTarget; title: string; description?: string },
	categories: FormAssistCategoryOption[]
): FormAssistQuestionSpec {
	const target: FormAssistTarget = params.target ?? 'activity';
	const subjectLabel = target === 'routine' ? 'Recurring routine title' : 'Activity title';
	const inputLines = [`${subjectLabel}: "${params.title.trim()}"`];
	if (params.description?.trim()) {
		inputLines.push(`Additional notes: "${params.description.trim()}"`);
	}

	const durationConfig = DURATION_RUBRIC[target];

	const questions: Record<string, DecisionQuestion> = {
		focus_level: {
			type: 'score',
			instructions:
				'Rate the cognitive focus level required on an ordered scale from LOW (0) to HIGH (2), considering whether it can run in parallel with other tasks.',
			criteria: [
				'LOW — Passive or automatic activity that requires minimal mental effort and can easily run in parallel with something else (e.g. listening to podcasts/YouTube, routine chores, laundry, groceries).',
				'MEDIUM — Moderate attention: cannot be paired with another demanding task, only with a passive/LOW-focus activity like listening to a podcast (e.g. workouts, processing emails, cooking, standard meetings).',
				'HIGH — Exclusive deep cognitive focus: requires full attention and cannot be paired with anything else (e.g. coding, debugging, system design, technical reading/study).'
			],
			levelLabels: FOCUS_LEVEL_LABELS
		},
		estimated_minutes: {
			type: 'score',
			instructions:
				target === 'routine'
					? 'Estimate the typical duration in minutes for one occurrence of this recurring routine.'
					: 'Estimate the typical default session duration in minutes for this activity.',
			criteria: durationConfig.criteria,
			levelLabels: durationConfig.labels
		}
	};

	if (categories.length > 0) {
		const categoryCriteria: Record<string, string> = {};
		for (const cat of categories) {
			const examples =
				cat.sampleActivities.length > 0
					? ` (examples in this workspace: ${cat.sampleActivities.slice(0, 6).join(', ')})`
					: '';
			categoryCriteria[cat.id] = `${cat.name}${examples}`;
		}
		categoryCriteria.none = 'None of the workspace categories fit even loosely.';

		questions.category = {
			type: 'choice',
			instructions:
				'Pick the closest matching workspace category for this title. Pick "none" only if none of the categories are relevant at all.',
			criteria: categoryCriteria
		};
	}

	return {
		input: inputLines.join('\n'),
		questions
	};
}

/**
 * Pure mapper: picks the top-scoring category (if not "none"), focus level, and estimated duration.
 */
export function applyFormAssistGate(
	answers: Record<string, DecisionQuestionAnswer>,
	categories: FormAssistCategoryOption[]
): FormAssistDecisionResult {
	const categoryAnswer = answers.category;
	const focusAnswer = answers.focus_level;
	const durationAnswer = answers.estimated_minutes;

	const focusLevel =
		focusAnswer && isFocusLevel(focusAnswer.selected) ? focusAnswer.selected : null;
	const estimatedMinutes = parseMinutesLabel(durationAnswer?.selected);

	let categoryId: string | null = null;
	let categoryName: string | null = null;
	if (categoryAnswer && categoryAnswer.selected !== 'none') {
		const matched = categories.find((c) => c.id === categoryAnswer.selected);
		if (matched) {
			categoryId = matched.id;
			categoryName = matched.name;
		}
	}

	return {
		status: categoryId || focusLevel || estimatedMinutes ? 'suggest' : 'abstain',
		categoryId,
		categoryName,
		categoryConfidence: categoryAnswer?.confidence ?? 0,
		focusLevel,
		focusConfidence: focusAnswer?.confidence ?? 0,
		estimatedMinutes,
		estimatedMinutesConfidence: durationAnswer?.confidence ?? 0
	};
}
