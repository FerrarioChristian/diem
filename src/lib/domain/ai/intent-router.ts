import type { FocusLevel } from '#lib/domain/focus.js';
import type {
	DecisionQuestion,
	DecisionQuestionAnswer,
	DecisionQuestionSpec
} from './decision-types.js';

export type IntentRouterTargetKind = 'ACTIVITY' | 'PLAN_ITEM' | 'ROUTINE';

export interface IntentRouterActivity {
	id: string;
	name: string;
	categoryName: string | null;
	focusLevel: FocusLevel;
	description: string | null;
	defaultSessionMinutes: number | null;
}

export interface IntentRouterRoutine {
	id: string;
	title: string;
	time: string | null;
	focusLevel: FocusLevel;
	estimatedMinutes: number;
}

export interface IntentRouterPlanItem {
	id: string;
	title: string;
	time: string | null;
	focusLevel: FocusLevel;
	estimatedMinutes: number | null;
	activityId: string | null;
}

export interface IntentRouterActiveTimer {
	kind: IntentRouterTargetKind;
	targetId: string;
	label: string;
	focusLevel: FocusLevel;
}

export interface IntentRouterContext {
	activeDateStr: string;
	activities: IntentRouterActivity[];
	routines: IntentRouterRoutine[];
	todayPlanItems: IntentRouterPlanItem[];
	activeTimers: IntentRouterActiveTimer[];
}

export type IntentRouterAction =
	| {
			type: 'start_timer';
			target: {
				kind: IntentRouterTargetKind;
				id: string;
				label: string;
				focusLevel: FocusLevel;
				activityId?: string | null;
			};
			pomodoroMinutes?: number | null;
			routineMode?: 'stopwatch' | 'countdown';
	  }
	| {
			type: 'stop_timer';
			target: {
				kind: IntentRouterTargetKind;
				id: string;
				label: string;
			};
	  };

export type IntentEscalationReason =
	| 'decision_unconfigured'
	| 'provider_error'
	| 'ambiguous'
	| 'complex_intent'
	| 'low_intent_confidence'
	| 'no_active_timer'
	| 'ambiguous_active_timer'
	| 'unresolved_target'
	| 'low_target_confidence'
	| 'already_running';

export type IntentRouterDecision =
	| {
			outcome: 'execute';
			action: IntentRouterAction;
			confidence: number;
	  }
	| {
			outcome: 'escalate';
			reason: IntentEscalationReason;
			resolvedIntent?: string;
			confidence?: number;
	  };

export interface IntentRouterPolicy {
	/** Minimum calibrated probability required on `intent` and `target_entity`. */
	minConfidence: number;
	/** Maximum `P(is_ambiguous)` allowed before escalating to System 2. */
	maxAmbiguity: number;
}

export const DEFAULT_INTENT_ROUTER_POLICY: IntentRouterPolicy = {
	minConfidence: 0.75,
	maxAmbiguity: 0.55
};

const MAX_ACTIVITIES_IN_CRITERIA = 40;
const MAX_ROUTINES_IN_CRITERIA = 30;
const MAX_PLAN_ITEMS_IN_CRITERIA = 20;
const MIN_DURATION_MINUTES = 1;
const MAX_DURATION_MINUTES = 240;
const DEFAULT_POMODORO_MINUTES = 25;

/**
 * Pure deterministic duration parser for natural Italian & English timer commands.
 * Supports forms like "25 minuti", "45 min", "30-minute", "1 ora e 30 minuti", "1h 15m", "2 hours".
 * Returns `null` when no valid duration in [1..240] minutes is present.
 */
export function extractExplicitDurationMinutes(prompt: string): number | null {
	const normalized = prompt.trim().toLowerCase();
	if (!normalized) return null;

	// Combined hours + minutes: "1h 30m", "1 ora e 30 minuti", "1 hour 15 mins"
	const combinedMatch =
		/\b(\d{1,2})\s*(?:h|hr|hrs|hour|hours|ora|ore)\s*(?:e|and)?\s*(\d{1,2})\s*(?:m|min|mins|minute|minutes|minuto|minuti)?\b/i.exec(
			normalized
		);
	if (combinedMatch) {
		const hours = Number(combinedMatch[1]);
		const mins = Number(combinedMatch[2]);
		const total = hours * 60 + mins;
		if (total >= MIN_DURATION_MINUTES && total <= MAX_DURATION_MINUTES) {
			return total;
		}
		return null;
	}

	// Explicit minutes: "25 minuti", "45-minute", "30 min", "20m" (require `m` attached to avoid matching meters like "100 m")
	const minutesMatch =
		/\b(\d{1,3})(?:\s*(?:-|\s)*(?:minuti|minuto|minutes|minute|mins|min)|m)\b/i.exec(normalized);
	if (minutesMatch) {
		const mins = Number(minutesMatch[1]);
		if (mins >= MIN_DURATION_MINUTES && mins <= MAX_DURATION_MINUTES) {
			return mins;
		}
		return null;
	}

	// Explicit hours only: "1 ora", "2 hours", "1h"
	const hoursMatch = /\b(\d{1,2})\s*(?:-|\s)*(?:ore|ora|hours|hour|hrs|hr|h)\b/i.exec(normalized);
	if (hoursMatch) {
		const total = Number(hoursMatch[1]) * 60;
		if (total >= MIN_DURATION_MINUTES && total <= MAX_DURATION_MINUTES) {
			return total;
		}
		return null;
	}

	return null;
}

function buildTargetEntityCriteria(context: IntentRouterContext): Record<string, string> {
	const criteria: Record<string, string> = {};

	const activeActivityIds = new Set(
		context.activeTimers.filter((t) => t.kind === 'ACTIVITY').map((t) => t.targetId)
	);
	const activeRoutineIds = new Set(
		context.activeTimers.filter((t) => t.kind === 'ROUTINE').map((t) => t.targetId)
	);
	const activePlanIds = new Set(
		context.activeTimers.filter((t) => t.kind === 'PLAN_ITEM').map((t) => t.targetId)
	);

	// Prioritize currently running entities so stop_timer disambiguation always sees them
	const prioritizedActivities = [
		...context.activities.filter((a) => activeActivityIds.has(a.id)),
		...context.activities.filter((a) => !activeActivityIds.has(a.id))
	].slice(0, MAX_ACTIVITIES_IN_CRITERIA);

	for (const act of prioritizedActivities) {
		const details = [
			`Activity "${act.name}"`,
			act.categoryName ? `category: ${act.categoryName}` : null,
			`focus: ${act.focusLevel}`,
			act.description ? `details: ${act.description.slice(0, 80)}` : null,
			activeActivityIds.has(act.id) ? '(currently running)' : null
		].filter(Boolean);
		criteria[`activity:${act.id}`] = details.join(' — ');
	}

	const prioritizedRoutines = [
		...context.routines.filter((r) => activeRoutineIds.has(r.id)),
		...context.routines.filter((r) => !activeRoutineIds.has(r.id))
	].slice(0, MAX_ROUTINES_IN_CRITERIA);

	for (const rtn of prioritizedRoutines) {
		const details = [
			`Routine "${rtn.title}"`,
			rtn.time ? `scheduled at ${rtn.time}` : null,
			`focus: ${rtn.focusLevel}`,
			activeRoutineIds.has(rtn.id) ? '(currently running)' : null
		].filter(Boolean);
		criteria[`routine:${rtn.id}`] = details.join(' — ');
	}

	const prioritizedPlans = [
		...context.todayPlanItems.filter((p) => activePlanIds.has(p.id)),
		...context.todayPlanItems.filter((p) => !activePlanIds.has(p.id))
	].slice(0, MAX_PLAN_ITEMS_IN_CRITERIA);

	for (const plan of prioritizedPlans) {
		const details = [
			`Today's scheduled block "${plan.title}"`,
			plan.time ? `at ${plan.time}` : null,
			`focus: ${plan.focusLevel}`,
			activePlanIds.has(plan.id) ? '(currently running)' : null
		].filter(Boolean);
		criteria[`plan:${plan.id}`] = details.join(' — ');
	}

	criteria.none =
		'No matching activity, routine, or today plan item exists in the workspace, or the user request does not clearly specify one.';

	return criteria;
}

/**
 * Pure domain builder: translates a natural-language command + live user workspace context
 * into parallel System 1 Decision Model questions (`intent`, `target_entity`, `timer_mode`, `is_ambiguous`).
 */
export function buildIntentRouterQuestionSpec(
	prompt: string,
	context: IntentRouterContext
): DecisionQuestionSpec {
	const activeSummary =
		context.activeTimers.length > 0
			? context.activeTimers.map((t) => `${t.label} (${t.kind})`).join(', ')
			: 'none';

	const input = [
		`User command: "${prompt.trim()}"`,
		`Workspace state on ${context.activeDateStr}:`,
		`- Active timers running right now: ${activeSummary}`,
		`- Available activities: ${
			context.activities
				.slice(0, MAX_ACTIVITIES_IN_CRITERIA)
				.map((a) => a.name)
				.join(', ') || 'none'
		}`,
		`- Routines: ${
			context.routines
				.slice(0, MAX_ROUTINES_IN_CRITERIA)
				.map((r) => r.title)
				.join(', ') || 'none'
		}`,
		`- Today's scheduled blocks: ${
			context.todayPlanItems
				.slice(0, MAX_PLAN_ITEMS_IN_CRITERIA)
				.map((p) => p.title)
				.join(', ') || 'none'
		}`
	].join('\n');

	const questions: Record<string, DecisionQuestion> = {
		intent: {
			type: 'choice',
			instructions:
				'Classify whether this user command is a single direct timer action (start a timer on an existing item, or stop a currently running timer) OR must be escalated to the full LLM assistant (questions about schedule, planning, creating/editing items, rescheduling, multi-step commands, or vague requests).',
			criteria: {
				start_timer:
					'User wants to start tracking time, a Pomodoro, or a countdown on ONE specific existing activity, routine, or today scheduled block.',
				stop_timer: 'User wants to stop or pause a currently running timer.',
				escalate_to_llm:
					'Anything else: asking about today/tomorrow schedule, creating new activities/todos, planning, rescheduling, multi-step commands, referencing non-existent items, or vague/ambiguous requests.'
			}
		},
		target_entity: {
			type: 'choice',
			instructions:
				'If the user wants to start or stop a specific timer, select the exact matching workspace entity (activity, routine, or today plan item). Match clear semantic synonyms (e.g. reading session -> Systems & Reading List), but pick "none" if the requested item does not exist in the list, is ambiguous, or is not specified.',
			criteria: buildTargetEntityCriteria(context)
		},
		timer_mode: {
			type: 'choice',
			instructions:
				'If the user is starting a timer, classify the requested timer mode (normal stopwatch, timed Pomodoro session, or routine countdown).',
			criteria: {
				normal: 'Standard stopwatch / regular timer with no explicit Pomodoro or countdown.',
				pomodoro:
					'Explicit Pomodoro or fixed-duration timed focus session (e.g. "25-minute pomodoro", "45-minute reading session").',
				countdown: 'Explicit countdown mode (typically on a routine).'
			}
		},
		is_ambiguous: {
			type: 'noul',
			instructions:
				'Is this command ambiguous, referencing an entity not present in the workspace, or requiring multi-step reasoning/planning?',
			criteria: {
				trueDescription:
					'Vague reference ("that thing from yesterday"), unknown entity not in the workspace, creating/planning/rescheduling, or multi-step request.',
				falseDescription:
					'Clear, unambiguous single start_timer or stop_timer action targeting an existing entity or active timer.'
			}
		}
	};

	return { input, questions };
}

type ResolvedTarget =
	| {
			kind: 'ACTIVITY';
			id: string;
			label: string;
			focusLevel: FocusLevel;
			defaultSessionMinutes: number | null;
	  }
	| {
			kind: 'ROUTINE';
			id: string;
			label: string;
			focusLevel: FocusLevel;
	  }
	| {
			kind: 'PLAN_ITEM';
			id: string;
			label: string;
			focusLevel: FocusLevel;
			activityId: string | null;
	  };

function resolveTargetOption(
	optionKey: string | undefined,
	context: IntentRouterContext
): ResolvedTarget | null {
	if (!optionKey || optionKey === 'none') return null;
	const colonIdx = optionKey.indexOf(':');
	if (colonIdx === -1) return null;
	const prefix = optionKey.slice(0, colonIdx);
	const id = optionKey.slice(colonIdx + 1);

	if (prefix === 'activity') {
		const found = context.activities.find((a) => a.id === id);
		return found
			? {
					kind: 'ACTIVITY',
					id: found.id,
					label: found.name,
					focusLevel: found.focusLevel,
					defaultSessionMinutes: found.defaultSessionMinutes
				}
			: null;
	}

	if (prefix === 'routine') {
		const found = context.routines.find((r) => r.id === id);
		return found
			? {
					kind: 'ROUTINE',
					id: found.id,
					label: found.title,
					focusLevel: found.focusLevel
				}
			: null;
	}

	if (prefix === 'plan') {
		const found = context.todayPlanItems.find((p) => p.id === id);
		return found
			? {
					kind: 'PLAN_ITEM',
					id: found.id,
					label: found.title,
					focusLevel: found.focusLevel,
					activityId: found.activityId
				}
			: null;
	}

	return null;
}

function evaluateStopTimer(
	answers: Record<string, DecisionQuestionAnswer>,
	context: IntentRouterContext,
	policy: IntentRouterPolicy,
	intentConfidence: number
): IntentRouterDecision {
	if (context.activeTimers.length === 0) {
		return {
			outcome: 'escalate',
			reason: 'no_active_timer',
			resolvedIntent: 'stop_timer',
			confidence: intentConfidence
		};
	}

	if (context.activeTimers.length === 1) {
		const active = context.activeTimers[0];
		return {
			outcome: 'execute',
			confidence: intentConfidence,
			action: {
				type: 'stop_timer',
				target: {
					kind: active.kind,
					id: active.targetId,
					label: active.label
				}
			}
		};
	}

	// Multiple timers running: allow direct stop only when target_entity unambiguously matches one
	const targetAnswer = answers.target_entity;
	if (targetAnswer && targetAnswer.confidence >= policy.minConfidence) {
		const resolved = resolveTargetOption(targetAnswer.selected, context);
		if (resolved) {
			const matchingActive = context.activeTimers.find(
				(t) => t.kind === resolved.kind && t.targetId === resolved.id
			);
			if (matchingActive) {
				return {
					outcome: 'execute',
					confidence: Math.min(intentConfidence, targetAnswer.confidence),
					action: {
						type: 'stop_timer',
						target: {
							kind: matchingActive.kind,
							id: matchingActive.targetId,
							label: matchingActive.label
						}
					}
				};
			}
		}
	}

	return {
		outcome: 'escalate',
		reason: 'ambiguous_active_timer',
		resolvedIntent: 'stop_timer',
		confidence: intentConfidence
	};
}

function evaluateStartTimer(
	prompt: string,
	answers: Record<string, DecisionQuestionAnswer>,
	context: IntentRouterContext,
	policy: IntentRouterPolicy,
	intentConfidence: number
): IntentRouterDecision {
	const targetAnswer = answers.target_entity;
	if (!targetAnswer || targetAnswer.selected === 'none') {
		return {
			outcome: 'escalate',
			reason: 'unresolved_target',
			resolvedIntent: 'start_timer',
			confidence: targetAnswer?.confidence ?? 0
		};
	}

	if (!(targetAnswer.confidence >= policy.minConfidence)) {
		return {
			outcome: 'escalate',
			reason: 'low_target_confidence',
			resolvedIntent: 'start_timer',
			confidence: Number.isFinite(targetAnswer.confidence) ? targetAnswer.confidence : 0
		};
	}

	const resolved = resolveTargetOption(targetAnswer.selected, context);
	if (!resolved) {
		return {
			outcome: 'escalate',
			reason: 'unresolved_target',
			resolvedIntent: 'start_timer',
			confidence: targetAnswer.confidence
		};
	}

	const alreadyRunning = context.activeTimers.some(
		(t) => t.kind === resolved.kind && t.targetId === resolved.id
	);
	if (alreadyRunning) {
		return {
			outcome: 'escalate',
			reason: 'already_running',
			resolvedIntent: 'start_timer',
			confidence: Math.min(intentConfidence, targetAnswer.confidence)
		};
	}

	const modeAnswer = answers.timer_mode;
	const explicitMinutes = extractExplicitDurationMinutes(prompt);
	const combinedConfidence = Math.min(intentConfidence, targetAnswer.confidence);

	if (resolved.kind === 'ROUTINE') {
		return {
			outcome: 'execute',
			confidence: combinedConfidence,
			action: {
				type: 'start_timer',
				target: {
					kind: 'ROUTINE',
					id: resolved.id,
					label: resolved.label,
					focusLevel: resolved.focusLevel
				},
				routineMode: modeAnswer?.selected === 'countdown' ? 'countdown' : 'stopwatch'
			}
		};
	}

	const wantsPomodoro = modeAnswer?.selected === 'pomodoro' || explicitMinutes !== null;
	const defaultMins =
		resolved.kind === 'ACTIVITY'
			? (resolved.defaultSessionMinutes ?? DEFAULT_POMODORO_MINUTES)
			: DEFAULT_POMODORO_MINUTES;
	const pomodoroMinutes = wantsPomodoro ? (explicitMinutes ?? defaultMins) : null;

	return {
		outcome: 'execute',
		confidence: combinedConfidence,
		action: {
			type: 'start_timer',
			target: {
				kind: resolved.kind,
				id: resolved.id,
				label: resolved.label,
				focusLevel: resolved.focusLevel,
				...(resolved.kind === 'PLAN_ITEM' ? { activityId: resolved.activityId } : {})
			},
			pomodoroMinutes
		}
	};
}

/**
 * Pure confidence-gated policy evaluator.
 * Applies the `noul` ambiguity gate and calibrated confidence thresholds so uncertain
 * or out-of-scope commands always fail safe by escalating to System 2.
 */
export function evaluateIntentRouterGate(params: {
	prompt: string;
	answers: Record<string, DecisionQuestionAnswer>;
	context: IntentRouterContext;
	policy?: IntentRouterPolicy;
}): IntentRouterDecision {
	const { prompt, answers, context } = params;
	const policy = params.policy ?? DEFAULT_INTENT_ROUTER_POLICY;

	const ambiguityAnswer = answers.is_ambiguous;
	const ambiguityVal = ambiguityAnswer?.numericValue ?? 0;
	if (ambiguityAnswer && (!Number.isFinite(ambiguityVal) || ambiguityVal >= policy.maxAmbiguity)) {
		return {
			outcome: 'escalate',
			reason: 'ambiguous',
			resolvedIntent: answers.intent?.selected,
			confidence: Number.isFinite(ambiguityVal) ? ambiguityVal : 1
		};
	}

	const intentAnswer = answers.intent;
	if (!intentAnswer || intentAnswer.selected === 'escalate_to_llm') {
		return {
			outcome: 'escalate',
			reason: 'complex_intent',
			resolvedIntent: intentAnswer?.selected ?? 'escalate_to_llm',
			confidence: intentAnswer?.confidence ?? 0
		};
	}

	if (!(intentAnswer.confidence >= policy.minConfidence)) {
		return {
			outcome: 'escalate',
			reason: 'low_intent_confidence',
			resolvedIntent: intentAnswer.selected,
			confidence: Number.isFinite(intentAnswer.confidence) ? intentAnswer.confidence : 0
		};
	}

	if (intentAnswer.selected === 'stop_timer') {
		return evaluateStopTimer(answers, context, policy, intentAnswer.confidence);
	}

	if (intentAnswer.selected === 'start_timer') {
		return evaluateStartTimer(prompt, answers, context, policy, intentAnswer.confidence);
	}

	return {
		outcome: 'escalate',
		reason: 'complex_intent',
		resolvedIntent: intentAnswer.selected,
		confidence: intentAnswer.confidence
	};
}
