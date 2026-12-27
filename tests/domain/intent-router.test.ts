import { describe, expect, test } from 'bun:test';
import {
	buildIntentRouterQuestionSpec,
	evaluateIntentRouterGate,
	extractExplicitDurationMinutes,
	type IntentRouterContext
} from '#lib/domain/ai/intent-router.js';
import type { DecisionQuestionAnswer } from '#lib/domain/ai/decision-types.js';

const BASE_CONTEXT: IntentRouterContext = {
	activeDateStr: '2026-12-18',
	activities: [
		{
			id: 'act-timetrack',
			name: 'TimeTrack App',
			categoryName: 'Coding',
			focusLevel: 'HIGH',
			description: 'SvelteKit 5 productivity app',
			defaultSessionMinutes: 60
		},
		{
			id: 'act-reading',
			name: 'Systems & Reading List',
			categoryName: 'Study & Reading',
			focusLevel: 'HIGH',
			description: 'Engineering books and papers',
			defaultSessionMinutes: null
		},
		{
			id: 'act-podcasts',
			name: 'Podcasts & YouTube',
			categoryName: 'Leisure & Media',
			focusLevel: 'LOW',
			description: 'Tech podcasts',
			defaultSessionMinutes: 30
		}
	],
	routines: [
		{
			id: 'rtn-dinner',
			title: 'Cook & Eat Dinner',
			time: '19:30',
			focusLevel: 'LOW',
			estimatedMinutes: 45
		}
	],
	todayPlanItems: [
		{
			id: 'pln-sync',
			title: 'Weekly architecture sync',
			time: '11:30',
			focusLevel: 'HIGH',
			estimatedMinutes: 45,
			activityId: 'act-timetrack'
		}
	],
	activeTimers: []
};

function choice(id: string, selected: string, confidence: number): DecisionQuestionAnswer {
	return { id, type: 'choice', selected, confidence };
}

function noul(id: string, pTrue: number): DecisionQuestionAnswer {
	return {
		id,
		type: 'noul',
		selected: pTrue >= 0.5 ? 'true' : 'false',
		confidence: Math.max(pTrue, 1 - pTrue),
		numericValue: pTrue
	};
}

describe('extractExplicitDurationMinutes', () => {
	test('parses Italian and English minute expressions', () => {
		expect(extractExplicitDurationMinutes('Avvia un pomodoro da 25 minuti su TimeTrack')).toBe(25);
		expect(extractExplicitDurationMinutes('Start a 30-minute pomodoro on Reading')).toBe(30);
		expect(extractExplicitDurationMinutes('Sessione da 45 min adesso')).toBe(45);
		expect(extractExplicitDurationMinutes('Timer 15m su Workout')).toBe(15);
	});

	test('parses hours and combined hour + minute expressions', () => {
		expect(extractExplicitDurationMinutes('Sessione da 1 ora su Coding')).toBe(60);
		expect(extractExplicitDurationMinutes('Start a 2 hours deep work block')).toBe(120);
		expect(extractExplicitDurationMinutes('Avvia 1 ora e 30 minuti su TimeTrack')).toBe(90);
		expect(extractExplicitDurationMinutes('Start 1h 15m focus session')).toBe(75);
	});

	test('rejects out-of-range or absent durations', () => {
		expect(extractExplicitDurationMinutes('Avvia timer su TimeTrack App')).toBeNull();
		expect(extractExplicitDurationMinutes('Avvia timer da 0 minuti')).toBeNull();
		expect(extractExplicitDurationMinutes('Avvia timer da 600 minuti')).toBeNull();
		expect(extractExplicitDurationMinutes('Sessione da 5 ore')).toBeNull();
		expect(extractExplicitDurationMinutes('Corsa 100 m')).toBeNull();
		expect(extractExplicitDurationMinutes('Nuoto 500 m')).toBeNull();
	});
});

describe('buildIntentRouterQuestionSpec', () => {
	test('builds 4 parallel questions with rich workspace criteria and mandatory none fallback', () => {
		const spec = buildIntentRouterQuestionSpec('Avvia timer su TimeTrack App', BASE_CONTEXT);

		expect(spec.input).toContain('User command: "Avvia timer su TimeTrack App"');
		expect(spec.input).toContain('TimeTrack App');
		expect(spec.input).toContain('Cook & Eat Dinner');
		expect(spec.input).toContain('Weekly architecture sync');

		expect(Object.keys(spec.questions)).toEqual([
			'intent',
			'target_entity',
			'timer_mode',
			'is_ambiguous'
		]);

		const targetQ = spec.questions.target_entity;
		expect(targetQ.type).toBe('choice');
		if (targetQ.type === 'choice') {
			expect(targetQ.criteria['activity:act-timetrack']).toContain('TimeTrack App');
			expect(targetQ.criteria['routine:rtn-dinner']).toContain('Cook & Eat Dinner');
			expect(targetQ.criteria['plan:pln-sync']).toContain('Weekly architecture sync');
			expect(targetQ.criteria.none).toBeTruthy();
		}
	});
});

describe('evaluateIntentRouterGate', () => {
	test('executes start_timer on Activity (normal stopwatch)', () => {
		const decision = evaluateIntentRouterGate({
			prompt: 'Avvia il timer su TimeTrack App',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.96),
				target_entity: choice('target_entity', 'activity:act-timetrack', 0.94),
				timer_mode: choice('timer_mode', 'normal', 0.91),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});

		expect(decision).toEqual({
			outcome: 'execute',
			confidence: 0.94,
			action: {
				type: 'start_timer',
				target: {
					kind: 'ACTIVITY',
					id: 'act-timetrack',
					label: 'TimeTrack App',
					focusLevel: 'HIGH'
				},
				pomodoroMinutes: null
			}
		});
	});

	test('executes start_timer with explicit Pomodoro duration and default fallbacks', () => {
		const explicit = evaluateIntentRouterGate({
			prompt: 'Avvia un pomodoro da 30 minuti su Systems & Reading List',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.95),
				target_entity: choice('target_entity', 'activity:act-reading', 0.92),
				timer_mode: choice('timer_mode', 'pomodoro', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.08)
			}
		});
		expect(explicit.outcome).toBe('execute');
		if (explicit.outcome === 'execute' && explicit.action.type === 'start_timer') {
			expect(explicit.action.pomodoroMinutes).toBe(30);
		}

		// When Pomodoro requested without explicit minutes, falls back to activity default (60) or 25
		const activityDefault = evaluateIntentRouterGate({
			prompt: 'Avvia un pomodoro su TimeTrack App',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.95),
				target_entity: choice('target_entity', 'activity:act-timetrack', 0.95),
				timer_mode: choice('timer_mode', 'pomodoro', 0.88),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});
		expect(activityDefault.outcome).toBe('execute');
		if (activityDefault.outcome === 'execute' && activityDefault.action.type === 'start_timer') {
			expect(activityDefault.action.pomodoroMinutes).toBe(60);
		}

		const fallback25 = evaluateIntentRouterGate({
			prompt: 'Avvia un pomodoro su Systems & Reading List',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.95),
				target_entity: choice('target_entity', 'activity:act-reading', 0.92),
				timer_mode: choice('timer_mode', 'pomodoro', 0.88),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});
		expect(fallback25.outcome).toBe('execute');
		if (fallback25.outcome === 'execute' && fallback25.action.type === 'start_timer') {
			expect(fallback25.action.pomodoroMinutes).toBe(25);
		}
	});

	test('executes start_timer on Routine (countdown vs stopwatch) and Plan Item', () => {
		const routineDecision = evaluateIntentRouterGate({
			prompt: 'Avvia countdown su Cook & Eat Dinner',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.93),
				target_entity: choice('target_entity', 'routine:rtn-dinner', 0.91),
				timer_mode: choice('timer_mode', 'countdown', 0.89),
				is_ambiguous: noul('is_ambiguous', 0.07)
			}
		});
		expect(routineDecision).toEqual({
			outcome: 'execute',
			confidence: 0.91,
			action: {
				type: 'start_timer',
				target: {
					kind: 'ROUTINE',
					id: 'rtn-dinner',
					label: 'Cook & Eat Dinner',
					focusLevel: 'LOW'
				},
				routineMode: 'countdown'
			}
		});

		const planDecision = evaluateIntentRouterGate({
			prompt: 'Cronometra il blocco Weekly architecture sync',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.9),
				target_entity: choice('target_entity', 'plan:pln-sync', 0.88),
				timer_mode: choice('timer_mode', 'normal', 0.85),
				is_ambiguous: noul('is_ambiguous', 0.1)
			}
		});
		expect(planDecision).toEqual({
			outcome: 'execute',
			confidence: 0.88,
			action: {
				type: 'start_timer',
				target: {
					kind: 'PLAN_ITEM',
					id: 'pln-sync',
					label: 'Weekly architecture sync',
					focusLevel: 'HIGH',
					activityId: 'act-timetrack'
				},
				pomodoroMinutes: null
			}
		});
	});

	test('escalates start_timer when target is missing, low-confidence, or already running', () => {
		const missingTarget = evaluateIntentRouterGate({
			prompt: 'Avvia timer su Corso di Giapponese',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.91),
				target_entity: choice('target_entity', 'none', 0.87),
				timer_mode: choice('timer_mode', 'normal', 0.8),
				is_ambiguous: noul('is_ambiguous', 0.2)
			}
		});
		expect(missingTarget.outcome).toBe('escalate');
		if (missingTarget.outcome === 'escalate') {
			expect(missingTarget.reason).toBe('unresolved_target');
		}

		const lowConfTarget = evaluateIntentRouterGate({
			prompt: 'Avvia timer su quella cosa di studio',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.9),
				target_entity: choice('target_entity', 'activity:act-reading', 0.62),
				timer_mode: choice('timer_mode', 'normal', 0.8),
				is_ambiguous: noul('is_ambiguous', 0.3)
			}
		});
		expect(lowConfTarget.outcome).toBe('escalate');
		if (lowConfTarget.outcome === 'escalate') {
			expect(lowConfTarget.reason).toBe('low_target_confidence');
		}

		const alreadyRunning = evaluateIntentRouterGate({
			prompt: 'Avvia timer su TimeTrack App',
			context: {
				...BASE_CONTEXT,
				activeTimers: [
					{
						kind: 'ACTIVITY',
						targetId: 'act-timetrack',
						label: 'TimeTrack App',
						focusLevel: 'HIGH'
					}
				]
			},
			answers: {
				intent: choice('intent', 'start_timer', 0.95),
				target_entity: choice('target_entity', 'activity:act-timetrack', 0.95),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});
		expect(alreadyRunning.outcome).toBe('escalate');
		if (alreadyRunning.outcome === 'escalate') {
			expect(alreadyRunning.reason).toBe('already_running');
		}
	});

	test('handles stop_timer across 0, 1, and multiple active timers safely', () => {
		// 0 active -> escalate
		const noneActive = evaluateIntentRouterGate({
			prompt: 'Ferma il timer',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'stop_timer', 0.95),
				target_entity: choice('target_entity', 'none', 0.9),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.1)
			}
		});
		expect(noneActive.outcome).toBe('escalate');
		if (noneActive.outcome === 'escalate') {
			expect(noneActive.reason).toBe('no_active_timer');
		}

		// 1 active -> execute directly
		const singleActive = evaluateIntentRouterGate({
			prompt: 'Ferma il timer',
			context: {
				...BASE_CONTEXT,
				activeTimers: [
					{
						kind: 'ACTIVITY',
						targetId: 'act-timetrack',
						label: 'TimeTrack App',
						focusLevel: 'HIGH'
					}
				]
			},
			answers: {
				intent: choice('intent', 'stop_timer', 0.96),
				target_entity: choice('target_entity', 'none', 0.8),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});
		expect(singleActive).toEqual({
			outcome: 'execute',
			confidence: 0.96,
			action: {
				type: 'stop_timer',
				target: {
					kind: 'ACTIVITY',
					id: 'act-timetrack',
					label: 'TimeTrack App'
				}
			}
		});

		const twoActiveContext: IntentRouterContext = {
			...BASE_CONTEXT,
			activeTimers: [
				{
					kind: 'ACTIVITY',
					targetId: 'act-podcasts',
					label: 'Podcasts & YouTube',
					focusLevel: 'LOW'
				},
				{ kind: 'ROUTINE', targetId: 'rtn-dinner', label: 'Cook & Eat Dinner', focusLevel: 'LOW' }
			]
		};

		// 2 active + generic prompt -> escalate
		const twoActiveAmbiguous = evaluateIntentRouterGate({
			prompt: 'Ferma il timer',
			context: twoActiveContext,
			answers: {
				intent: choice('intent', 'stop_timer', 0.95),
				target_entity: choice('target_entity', 'none', 0.85),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.1)
			}
		});
		expect(twoActiveAmbiguous.outcome).toBe('escalate');
		if (twoActiveAmbiguous.outcome === 'escalate') {
			expect(twoActiveAmbiguous.reason).toBe('ambiguous_active_timer');
		}

		// 2 active + specific target above threshold -> execute on that exact timer
		const twoActiveSpecific = evaluateIntentRouterGate({
			prompt: 'Ferma il timer su Podcasts & YouTube',
			context: twoActiveContext,
			answers: {
				intent: choice('intent', 'stop_timer', 0.95),
				target_entity: choice('target_entity', 'activity:act-podcasts', 0.93),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.05)
			}
		});
		expect(twoActiveSpecific).toEqual({
			outcome: 'execute',
			confidence: 0.93,
			action: {
				type: 'stop_timer',
				target: {
					kind: 'ACTIVITY',
					id: 'act-podcasts',
					label: 'Podcasts & YouTube'
				}
			}
		});
	});

	test('escalates when noul ambiguity gate triggers or intent is complex/low-confidence', () => {
		const ambiguous = evaluateIntentRouterGate({
			prompt: 'Fai partire il timer per quella cosa di ieri',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.88),
				target_entity: choice('target_entity', 'activity:act-timetrack', 0.8),
				timer_mode: choice('timer_mode', 'normal', 0.8),
				is_ambiguous: noul('is_ambiguous', 0.72)
			}
		});
		expect(ambiguous.outcome).toBe('escalate');
		if (ambiguous.outcome === 'escalate') {
			expect(ambiguous.reason).toBe('ambiguous');
		}

		const complex = evaluateIntentRouterGate({
			prompt: 'Pianifica domani alle 16 dentista',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'escalate_to_llm', 0.97),
				target_entity: choice('target_entity', 'none', 0.98),
				timer_mode: choice('timer_mode', 'normal', 0.9),
				is_ambiguous: noul('is_ambiguous', 0.1)
			}
		});
		expect(complex.outcome).toBe('escalate');
		if (complex.outcome === 'escalate') {
			expect(complex.reason).toBe('complex_intent');
		}

		const lowIntent = evaluateIntentRouterGate({
			prompt: 'Qualcosa col timer',
			context: BASE_CONTEXT,
			answers: {
				intent: choice('intent', 'start_timer', 0.61),
				target_entity: choice('target_entity', 'activity:act-timetrack', 0.85),
				timer_mode: choice('timer_mode', 'normal', 0.8),
				is_ambiguous: noul('is_ambiguous', 0.2)
			}
		});
		expect(lowIntent.outcome).toBe('escalate');
		if (lowIntent.outcome === 'escalate') {
			expect(lowIntent.reason).toBe('low_intent_confidence');
		}
	});
});
