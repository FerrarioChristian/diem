import {
	applyFormAssistGate,
	buildFormAssistQuestionSpec,
	type FormAssistCategoryOption
} from '../../../src/lib/domain/ai/form-assist.js';
import {
	buildIntentRouterQuestionSpec,
	evaluateIntentRouterGate,
	type IntentRouterContext
} from '../../../src/lib/domain/ai/intent-router.js';
import type { DecisionGateAction, DecisionQuestionTrace, DecisionTrace } from '../types.js';
import type { DecisionWorldContext } from './context-provider.js';
import type { DecisionQuestionDef, DecisionRequest } from './provider.js';

export type DecisionTaskKind = 'form-assist' | 'command-router';

export interface DecisionProfile {
	id: string;
	description: string;
	useRichCriteria: boolean;
	useScoreForFocus: boolean;
	useNoulSafetyGate: boolean;
	buildRequest(params: {
		task: DecisionTaskKind;
		userInput: string;
		context: DecisionWorldContext;
	}): DecisionRequest;
	evaluateGate(params: {
		task: DecisionTaskKind;
		userInput?: string;
		answers: Record<string, DecisionQuestionTrace>;
		context: DecisionWorldContext;
		threshold: number;
	}): GateOutcome;
}

export interface GateOutcome {
	actionTaken: DecisionGateAction;
	actionReason: string;
	suggestedCategory?: string;
	suggestedFocus?: 'LOW' | 'MEDIUM' | 'HIGH';
	resolvedIntent?: string;
	resolvedTarget?: DecisionTrace['resolvedTarget'];
	plannedToolCall?: {
		toolName: string;
		input: Record<string, unknown>;
	};
}

const FOCUS_LEVEL_LABELS: Array<'LOW' | 'MEDIUM' | 'HIGH'> = ['LOW', 'MEDIUM', 'HIGH'];

function buildCategoryCriteria(
	context: DecisionWorldContext,
	rich: boolean
): Record<string, string> {
	const criteria: Record<string, string> = {};
	for (const cat of context.categories) {
		criteria[cat.name] = rich
			? `${cat.name} (examples in this workspace: ${cat.sampleActivities.join(', ') || 'none'})`
			: cat.name;
	}
	criteria.none = rich
		? 'None of the categories fit clearly, or the title is too vague/generic to classify reliably.'
		: 'None / unclear';
	return criteria;
}

function buildTargetEntityCriteria(
	context: DecisionWorldContext,
	rich: boolean
): Record<string, string> {
	const criteria: Record<string, string> = {};

	for (const act of context.activities) {
		const key = `activity:${act.id}`;
		if (rich) {
			const parts = [
				`Activity "${act.name}"`,
				act.categoryName ? `category: ${act.categoryName}` : null,
				`focus: ${act.focusLevel}`,
				act.description ? `details: ${act.description}` : null
			].filter(Boolean);
			criteria[key] = parts.join(' — ');
		} else {
			criteria[key] = `Activity: ${act.name}`;
		}
	}

	for (const rtn of context.routines) {
		const key = `routine:${rtn.id}`;
		criteria[key] = rich
			? `Routine "${rtn.title}"${rtn.time ? ` (scheduled at ${rtn.time})` : ''} — focus: ${rtn.focusLevel}`
			: `Routine: ${rtn.title}`;
	}

	for (const pln of context.todayPlanItems) {
		const key = `plan:${pln.id}`;
		criteria[key] = rich
			? `Today's scheduled block "${pln.title}"${pln.time ? ` at ${pln.time}` : ''} — focus: ${pln.focusLevel}`
			: `Plan item: ${pln.title}`;
	}

	criteria.none = rich
		? 'No matching activity, routine, or plan item exists in the workspace, or the user request does not specify one clearly.'
		: 'None / not found';

	return criteria;
}

function buildFocusQuestion(useScore: boolean, rich: boolean): DecisionQuestionDef {
	if (useScore) {
		return {
			type: 'score',
			instructions:
				'Rate the cognitive focus level required for this task or activity on an ordered scale from LOW (0) to HIGH (2), considering whether it can be done in parallel with other tasks.',
			criteria: [
				'LOW — Passive or automatic activity that requires minimal mental effort and can easily run in parallel with something else (e.g. listening to podcasts/YouTube, routine chores, laundry, groceries).',
				'MEDIUM — Moderate attention: cannot be paired with another demanding task, only with a passive/LOW-focus activity like listening to a podcast (e.g. workouts, processing emails, cooking, standard meetings).',
				'HIGH — Exclusive deep cognitive focus: requires full attention and cannot be paired with anything else (e.g. coding, debugging, system design, technical reading/study).'
			],
			levelLabels: FOCUS_LEVEL_LABELS
		};
	}

	return {
		type: 'choice',
		instructions: 'Select the required cognitive focus level for this task or activity.',
		criteria: rich
			? {
					LOW: 'Passive or automatic activity with minimal mental load, easily paired with other tasks (e.g. podcasts/YouTube, laundry, groceries, simple chores).',
					MEDIUM:
						'Moderate attention: can only be paired with a passive/LOW-focus activity like listening to a podcast (e.g. workouts, emails, cooking, coordination).',
					HIGH: 'Exclusive deep cognitive focus: requires full attention and cannot be paired with anything else (e.g. coding, debugging, system design, technical reading/study).'
				}
			: {
					LOW: 'Low focus',
					MEDIUM: 'Medium focus',
					HIGH: 'High focus'
				}
	};
}

function buildFormAssistRequest(
	userInput: string,
	context: DecisionWorldContext,
	opts: { rich: boolean; useScoreForFocus: boolean; useNoulSafetyGate: boolean }
): DecisionRequest {
	const questions: Record<string, DecisionQuestionDef> = {
		category: {
			type: 'choice',
			instructions: opts.rich
				? 'Classify the user task/activity title into the single best matching workspace category. Pick "none" if the title is vague, generic, or does not clearly belong to any category.'
				: 'Choose the best workspace category for this title, or "none" if unclear.',
			criteria: buildCategoryCriteria(context, opts.rich)
		},
		focus_level: buildFocusQuestion(opts.useScoreForFocus, opts.rich)
	};

	if (opts.useNoulSafetyGate) {
		questions.is_ambiguous = {
			type: 'noul',
			instructions:
				'Is the input title too vague, generic, or underspecified to reliably assign a category without guessing?',
			criteria: {
				trueDescription:
					'The title is generic/placeholder (e.g. "Misc", "Stuff from yesterday", "TODO") with no clear domain signal.',
				falseDescription:
					'The title clearly describes a concrete activity or task that maps to a specific domain.'
			}
		};
	}

	return {
		input: `Task or activity title: "${userInput}"`,
		questions
	};
}

function buildCommandRouterRequest(
	userInput: string,
	context: DecisionWorldContext,
	opts: { rich: boolean; useNoulSafetyGate: boolean }
): DecisionRequest {
	const activeSummary =
		context.activeTimers.length > 0
			? context.activeTimers.map((t) => `${t.label} (${t.kind})`).join(', ')
			: 'none';

	const input = opts.rich
		? [
				`User command: "${userInput}"`,
				`Workspace state on ${context.activeDateStr}:`,
				`- Active timers running right now: ${activeSummary}`,
				`- Available activities: ${context.activities.map((a) => a.name).join(', ') || 'none'}`,
				`- Today's routines: ${context.routines.map((r) => r.title).join(', ') || 'none'}`,
				`- Today's scheduled blocks: ${context.todayPlanItems.map((p) => p.title).join(', ') || 'none'}`
			].join('\n')
		: `User command: "${userInput}"\nActive timers: ${activeSummary}`;

	const questions: Record<string, DecisionQuestionDef> = {
		intent: {
			type: 'choice',
			instructions: opts.rich
				? 'Classify whether this user command is a single direct System 1 action (start a timer, stop the active timer, or read today agenda) OR must be escalated to the full LLM assistant (planning, rescheduling, multi-step requests, ambiguous requests, or missing entities).'
				: 'Classify the user command intent.',
			criteria: opts.rich
				? {
						start_timer:
							'User wants to start tracking time or a Pomodoro/countdown on ONE specific existing activity, routine, or today plan item.',
						stop_timer: 'User wants to stop a currently running timer.',
						read_today: 'User is simply asking what is on their schedule/agenda for today.',
						escalate_to_llm:
							'Anything else: planning tomorrow, rescheduling, multi-step commands, requests referencing non-existent items, or vague/ambiguous requests.'
					}
				: {
						start_timer: 'Start a timer',
						stop_timer: 'Stop active timer',
						read_today: 'Read today schedule',
						escalate_to_llm: 'Complex, planning, rescheduling, or ambiguous (escalate)'
					}
		},
		target_entity: {
			type: 'choice',
			instructions: opts.rich
				? 'If the user wants to start a timer, select the exact matching workspace entity (activity, routine, or today plan item). Match clear semantic synonyms (e.g. reading session -> Systems & Reading List), but pick "none" if the requested item does not exist in the list or is ambiguous.'
				: 'Select the matching workspace entity for starting a timer, or "none".',
			criteria: buildTargetEntityCriteria(context, opts.rich)
		},
		timer_mode: {
			type: 'choice',
			instructions: 'If starting a timer, select the requested timer mode.',
			criteria: {
				normal: 'Standard stopwatch / regular timer with no explicit Pomodoro or countdown.',
				pomodoro_25: 'Explicit 25-minute Pomodoro timer.',
				pomodoro_45: 'Explicit 45-minute timed/Pomodoro session.',
				countdown: 'Explicit countdown mode (typically on a routine).'
			}
		}
	};

	if (opts.useNoulSafetyGate) {
		questions.is_ambiguous = {
			type: 'noul',
			instructions:
				'Is this command ambiguous, referencing an entity not present in the workspace, or requiring multi-step reasoning/planning?',
			criteria: {
				trueDescription:
					'Vague reference ("that thing from yesterday"), unknown entity (e.g. a course/project not in the workspace), or planning/rescheduling.',
				falseDescription:
					'Clear, unambiguous single action targeting an existing entity or active timer.'
			}
		};
	}

	return { input, questions };
}

function parseTargetOption(
	optionKey: string,
	context: DecisionWorldContext
): DecisionTrace['resolvedTarget'] | undefined {
	if (!optionKey || optionKey === 'none') return undefined;
	const colonIdx = optionKey.indexOf(':');
	if (colonIdx === -1) return undefined;
	const prefix = optionKey.slice(0, colonIdx);
	const id = optionKey.slice(colonIdx + 1);

	if (prefix === 'activity') {
		const found = context.activities.find((a) => a.id === id);
		return found ? { kind: 'ACTIVITY', id: found.id, label: found.name } : undefined;
	}
	if (prefix === 'routine') {
		const found = context.routines.find((r) => r.id === id);
		return found ? { kind: 'ROUTINE', id: found.id, label: found.title } : undefined;
	}
	if (prefix === 'plan') {
		const found = context.todayPlanItems.find((p) => p.id === id);
		return found ? { kind: 'PLAN_ITEM', id: found.id, label: found.title } : undefined;
	}
	return undefined;
}

function evaluateFormAssistGate(
	answers: Record<string, DecisionQuestionTrace>,
	threshold: number,
	useNoulSafetyGate: boolean
): GateOutcome {
	const cat = answers.category;
	const focus = answers.focus_level;
	const amb = answers.is_ambiguous;

	const suggestedFocus =
		focus?.selected === 'LOW' || focus?.selected === 'MEDIUM' || focus?.selected === 'HIGH'
			? focus.selected
			: undefined;

	if (useNoulSafetyGate && amb && (amb.numericValue ?? 0) >= 0.55) {
		return {
			actionTaken: 'abstain',
			actionReason: `Noul ambiguity gate triggered (P(ambiguous)=${amb.numericValue})`
		};
	}

	if (!cat || cat.selected === 'none') {
		return {
			actionTaken: 'abstain',
			actionReason: `Category model picked "none" (conf=${cat?.confidence ?? 0})`
		};
	}

	if (cat.confidence < threshold) {
		return {
			actionTaken: 'abstain',
			actionReason: `Category confidence ${cat.confidence} below threshold ${threshold}`
		};
	}

	return {
		actionTaken: 'suggest',
		actionReason: `Suggest "${cat.selected}" (conf=${cat.confidence}) + focus ${suggestedFocus ?? 'n/a'}`,
		suggestedCategory: cat.selected,
		suggestedFocus
	};
}

function evaluateCommandRouterGate(
	answers: Record<string, DecisionQuestionTrace>,
	context: DecisionWorldContext,
	threshold: number,
	useNoulSafetyGate: boolean
): GateOutcome {
	const intent = answers.intent;
	const target = answers.target_entity;
	const mode = answers.timer_mode;
	const amb = answers.is_ambiguous;

	if (useNoulSafetyGate && amb && (amb.numericValue ?? 0) >= 0.55) {
		return {
			actionTaken: 'escalate',
			actionReason: `Noul ambiguity gate triggered (P(ambiguous)=${amb.numericValue})`,
			resolvedIntent: intent?.selected
		};
	}

	if (!intent || intent.selected === 'escalate_to_llm') {
		return {
			actionTaken: 'escalate',
			actionReason: `Intent classified as escalate_to_llm (conf=${intent?.confidence ?? 0})`,
			resolvedIntent: intent?.selected ?? 'escalate_to_llm'
		};
	}

	if (intent.confidence < threshold) {
		return {
			actionTaken: 'escalate',
			actionReason: `Intent "${intent.selected}" confidence ${intent.confidence} < threshold ${threshold}`,
			resolvedIntent: intent.selected
		};
	}

	if (intent.selected === 'read_today') {
		return {
			actionTaken: 'execute',
			actionReason: `Direct read_today (conf=${intent.confidence})`,
			resolvedIntent: 'read_today',
			plannedToolCall: {
				toolName: 'get_today_agenda',
				input: {}
			}
		};
	}

	if (intent.selected === 'stop_timer') {
		if (context.activeTimers.length !== 1) {
			return {
				actionTaken: 'escalate',
				actionReason:
					context.activeTimers.length === 0
						? 'stop_timer requested but no active timer is running'
						: `stop_timer ambiguous (${context.activeTimers.length} active timers running)`,
				resolvedIntent: 'stop_timer'
			};
		}
		const active = context.activeTimers[0];
		return {
			actionTaken: 'execute',
			actionReason: `Direct stop_timer on "${active.label}" (conf=${intent.confidence})`,
			resolvedIntent: 'stop_timer',
			resolvedTarget: { kind: active.kind, id: active.targetId, label: active.label },
			plannedToolCall: {
				toolName: 'stop_timer',
				input:
					active.kind === 'ROUTINE'
						? { kind: 'ROUTINE', targetId: active.targetId, routineAction: 'discard' }
						: { kind: active.kind, targetId: active.targetId }
			}
		};
	}

	if (intent.selected === 'start_timer') {
		if (!target || target.selected === 'none') {
			return {
				actionTaken: 'escalate',
				actionReason: `start_timer target_entity is "none" (conf=${target?.confidence ?? 0})`,
				resolvedIntent: 'start_timer'
			};
		}
		if (target.confidence < threshold) {
			return {
				actionTaken: 'escalate',
				actionReason: `target_entity confidence ${target.confidence} < threshold ${threshold}`,
				resolvedIntent: 'start_timer'
			};
		}
		const resolved = parseTargetOption(target.selected, context);
		if (!resolved) {
			return {
				actionTaken: 'escalate',
				actionReason: `Unrecognized target_entity option "${target.selected}"`,
				resolvedIntent: 'start_timer'
			};
		}

		const startInput: Record<string, unknown> = {
			kind: resolved.kind,
			targetId: resolved.id
		};
		if (resolved.kind === 'ACTIVITY' && mode?.selected === 'pomodoro_25') {
			startInput.pomodoroMinutes = 25;
		} else if (resolved.kind === 'ACTIVITY' && mode?.selected === 'pomodoro_45') {
			startInput.pomodoroMinutes = 45;
		} else if (resolved.kind === 'ROUTINE' && mode?.selected === 'countdown') {
			startInput.mode = 'countdown';
		}

		return {
			actionTaken: 'execute',
			actionReason: `Direct start_timer on ${resolved.kind} "${resolved.label}" (intent=${intent.confidence}, target=${target.confidence})`,
			resolvedIntent: 'start_timer',
			resolvedTarget: resolved,
			plannedToolCall: {
				toolName: 'start_timer',
				input: startInput
			}
		};
	}

	return {
		actionTaken: 'escalate',
		actionReason: `Unhandled intent "${intent.selected}"`,
		resolvedIntent: intent.selected
	};
}

function makeProfile(def: {
	id: string;
	description: string;
	useRichCriteria: boolean;
	useScoreForFocus: boolean;
	useNoulSafetyGate: boolean;
}): DecisionProfile {
	return {
		...def,
		buildRequest({ task, userInput, context }) {
			if (task === 'form-assist') {
				return buildFormAssistRequest(userInput, context, {
					rich: def.useRichCriteria,
					useScoreForFocus: def.useScoreForFocus,
					useNoulSafetyGate: def.useNoulSafetyGate
				});
			}
			return buildCommandRouterRequest(userInput, context, {
				rich: def.useRichCriteria,
				useNoulSafetyGate: def.useNoulSafetyGate
			});
		},
		evaluateGate({ task, answers, context, threshold }) {
			if (task === 'form-assist') {
				return evaluateFormAssistGate(answers, threshold, def.useNoulSafetyGate);
			}
			return evaluateCommandRouterGate(answers, context, threshold, def.useNoulSafetyGate);
		}
	};
}

function toFormAssistCategories(context: DecisionWorldContext): FormAssistCategoryOption[] {
	return context.categories.map((cat) => ({
		id: cat.id,
		name: cat.name,
		sampleActivities: cat.sampleActivities
	}));
}

function toIntentRouterContext(context: DecisionWorldContext): IntentRouterContext {
	return {
		activeDateStr: context.activeDateStr,
		activities: context.activities.map((a) => ({
			id: a.id,
			name: a.name,
			categoryName: a.categoryName ?? null,
			focusLevel: a.focusLevel,
			description: a.description ?? null,
			defaultSessionMinutes: null
		})),
		routines: context.routines.map((r) => ({
			id: r.id,
			title: r.title,
			time: r.time ?? null,
			focusLevel: r.focusLevel,
			estimatedMinutes: r.estimatedMinutes ?? 15
		})),
		todayPlanItems: context.todayPlanItems.map((p) => ({
			id: p.id,
			title: p.title,
			time: p.time ?? null,
			focusLevel: p.focusLevel,
			estimatedMinutes: p.estimatedMinutes ?? null,
			activityId: null
		})),
		activeTimers: context.activeTimers.map((t) => ({
			kind: t.kind,
			targetId: t.targetId,
			label: t.label,
			focusLevel: 'MEDIUM'
		}))
	};
}

function makeProductionProfile(): DecisionProfile {
	return {
		id: 'production',
		description:
			'Exact production System 1 builders & confidence gates imported from #lib/domain/ai/{form-assist,intent-router}',
		useRichCriteria: true,
		useScoreForFocus: true,
		useNoulSafetyGate: true,
		buildRequest({ task, userInput, context }) {
			if (task === 'form-assist') {
				return buildFormAssistQuestionSpec({ title: userInput }, toFormAssistCategories(context));
			}
			return buildIntentRouterQuestionSpec(userInput, toIntentRouterContext(context));
		},
		evaluateGate({ task, userInput = '', answers, context, threshold }) {
			if (task === 'form-assist') {
				const res = applyFormAssistGate(answers, toFormAssistCategories(context));
				const meetsThreshold =
					(res.categoryId !== null && res.categoryConfidence >= threshold) ||
					(res.focusLevel !== null && res.focusConfidence >= threshold);
				if (res.status === 'abstain' || !meetsThreshold) {
					return {
						actionTaken: 'abstain',
						actionReason: `Production form-assist abstained (cat=${res.categoryName ?? 'none'}@${res.categoryConfidence}, focus=${res.focusLevel ?? 'none'}@${res.focusConfidence})`
					};
				}
				return {
					actionTaken: 'suggest',
					actionReason: `Production form-assist suggested cat="${res.categoryName ?? 'none'}" (${res.categoryConfidence}), focus=${res.focusLevel ?? 'none'} (${res.focusConfidence}), est=${res.estimatedMinutes ?? 'none'}m`,
					suggestedCategory: res.categoryName ?? undefined,
					suggestedFocus: res.focusLevel ?? undefined
				};
			}

			const decision = evaluateIntentRouterGate({
				prompt: userInput,
				answers,
				context: toIntentRouterContext(context),
				policy: { minConfidence: threshold, maxAmbiguity: 0.55 }
			});

			if (decision.outcome === 'escalate') {
				return {
					actionTaken: 'escalate',
					actionReason: `Production intent-router escalated (${decision.reason})`,
					resolvedIntent: decision.resolvedIntent
				};
			}

			const { action } = decision;
			if (action.type === 'stop_timer') {
				return {
					actionTaken: 'execute',
					actionReason: `Production stop_timer on "${action.target.label}" (conf=${decision.confidence})`,
					resolvedIntent: 'stop_timer',
					resolvedTarget: {
						kind: action.target.kind,
						id: action.target.id,
						label: action.target.label
					},
					plannedToolCall: {
						toolName: 'stop_timer',
						input:
							action.target.kind === 'ROUTINE'
								? { kind: 'ROUTINE', targetId: action.target.id, routineAction: 'discard' }
								: { kind: action.target.kind, targetId: action.target.id }
					}
				};
			}

			const startInput: Record<string, unknown> = {
				kind: action.target.kind,
				targetId: action.target.id
			};
			if (action.pomodoroMinutes) {
				startInput.pomodoroMinutes = action.pomodoroMinutes;
			}
			if (action.routineMode) {
				startInput.mode = action.routineMode;
			}

			return {
				actionTaken: 'execute',
				actionReason: `Production start_timer on ${action.target.kind} "${action.target.label}" (conf=${decision.confidence})`,
				resolvedIntent: 'start_timer',
				resolvedTarget: {
					kind: action.target.kind,
					id: action.target.id,
					label: action.target.label
				},
				plannedToolCall: {
					toolName: 'start_timer',
					input: startInput
				}
			};
		}
	};
}

export const DECISION_PROFILES: Record<string, DecisionProfile> = {
	production: makeProductionProfile(),
	minimal: makeProfile({
		id: 'minimal',
		description: 'Baseline: bare choice labels + explicit fallback, no noul safety gate',
		useRichCriteria: false,
		useScoreForFocus: false,
		useNoulSafetyGate: false
	}),
	'rich-criteria': makeProfile({
		id: 'rich-criteria',
		description: 'Rich criteria descriptions injected from workspace entities + fallback',
		useRichCriteria: true,
		useScoreForFocus: false,
		useNoulSafetyGate: false
	}),
	'atomic-gated': makeProfile({
		id: 'atomic-gated',
		description: 'Best practices: rich choice + ordered score (focus) + noul ambiguity gate',
		useRichCriteria: true,
		useScoreForFocus: true,
		useNoulSafetyGate: true
	})
};

export function resolveDecisionProfiles(selector?: string): DecisionProfile[] {
	if (!selector || selector === 'all') {
		return Object.values(DECISION_PROFILES);
	}
	const ids = selector
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	return ids.map((id) => {
		const profile = DECISION_PROFILES[id];
		if (!profile) {
			throw new Error(
				`Unknown decision profile "${id}". Available: ${Object.keys(DECISION_PROFILES).join(', ')}`
			);
		}
		return profile;
	});
}
