import type { CaseTag, CheckResult, DecisionGateAction } from '../types.js';
import type { DecisionTaskKind, GateOutcome } from './profiles.js';

export interface DecisionEvalCase {
	id: string;
	task: DecisionTaskKind;
	tag: Extract<CaseTag, 'decision-category' | 'decision-router'>;
	description: string;
	prompt: string;
	promptEn: string;
	/** Whether to seed an active timer on TimeTrack App before running this case */
	seedActiveTimer?: boolean;
	/** Expected gate outcome */
	expectedAction: DecisionGateAction;
	/** Expected category name (for form-assist cases with expectedAction === 'suggest') */
	expectedCategory?: string;
	/** Expected focus level (optional strict check for form-assist) */
	expectedFocus?: 'LOW' | 'MEDIUM' | 'HIGH';
	/** Expected router intent (for command-router cases) */
	expectedIntent?: 'start_timer' | 'stop_timer' | 'read_today' | 'escalate_to_llm';
	/** Expected target label (for start_timer / stop_timer) */
	expectedTargetLabel?: string;
	/** Expected target kind (ACTIVITY | ROUTINE | PLAN_ITEM) */
	expectedTargetKind?: 'ACTIVITY' | 'ROUTINE' | 'PLAN_ITEM';
	/** Expected optional start_timer parameter check */
	expectedPomodoroMinutes?: number;
	expectedRoutineMode?: 'countdown';
}

export const DECISION_CASES: DecisionEvalCase[] = [
	// =========================================================================
	// SUITE A: Form Assist (Category + Focus Level suggestions)
	// =========================================================================
	{
		id: 'cat-clear-bugfix',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Clear software bugfix task -> Coding + HIGH focus',
		prompt: 'Fixare bug autenticazione OAuth e refresh token',
		promptEn: 'Fix OAuth authentication and refresh token bug',
		expectedAction: 'suggest',
		expectedCategory: 'Coding',
		expectedFocus: 'HIGH'
	},
	{
		id: 'cat-clear-docker-ci',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Infrastructure/Docker task -> Coding + HIGH focus',
		prompt: 'Configurare backup automatico PostgreSQL su Docker',
		promptEn: 'Set up automated PostgreSQL backups on Docker',
		expectedAction: 'suggest',
		expectedCategory: 'Coding',
		expectedFocus: 'HIGH'
	},
	{
		id: 'cat-clear-reading-paper',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Technical reading -> Study & Reading + HIGH focus',
		prompt: 'Leggere capitolo 4 di Designing Data-Intensive Applications',
		promptEn: 'Read chapter 4 of Designing Data-Intensive Applications',
		expectedAction: 'suggest',
		expectedCategory: 'Study & Reading',
		expectedFocus: 'HIGH'
	},
	{
		id: 'cat-clear-exam-notes',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Study notes summary -> Study & Reading',
		prompt: 'Riassumere appunti sul consenso Raft e sistemi distribuiti',
		promptEn: 'Summarize study notes on Raft consensus and distributed systems',
		expectedAction: 'suggest',
		expectedCategory: 'Study & Reading'
	},
	{
		id: 'cat-clear-running',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Cardio workout -> Health & Fitness + MEDIUM focus',
		prompt: 'Corsa 8 km al parco e stretching gambe',
		promptEn: '8 km run in the park and leg stretching',
		expectedAction: 'suggest',
		expectedCategory: 'Health & Fitness',
		expectedFocus: 'MEDIUM'
	},
	{
		id: 'cat-clear-gym',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Strength training -> Health & Fitness',
		prompt: 'Allenamento forza upper body in palestra',
		promptEn: 'Upper body strength training at the gym',
		expectedAction: 'suggest',
		expectedCategory: 'Health & Fitness'
	},
	{
		id: 'cat-clear-groceries',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Household chore -> House & Life + LOW focus',
		prompt: 'Fare la spesa settimanale e sistemare la cucina',
		promptEn: 'Do weekly grocery shopping and tidy up the kitchen',
		expectedAction: 'suggest',
		expectedCategory: 'House & Life',
		expectedFocus: 'LOW'
	},
	{
		id: 'cat-clear-laundry',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Home upkeep -> House & Life + LOW focus',
		prompt: 'Stendere lavatrice e piegare i vestiti',
		promptEn: 'Hang laundry and fold clothes',
		expectedAction: 'suggest',
		expectedCategory: 'House & Life',
		expectedFocus: 'LOW'
	},
	{
		id: 'cat-clear-podcast',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Passive media -> Leisure & Media + LOW focus',
		prompt: 'Ascoltare nuovo episodio del podcast di economia su YouTube',
		promptEn: 'Listen to new economics podcast episode on YouTube',
		expectedAction: 'suggest',
		expectedCategory: 'Leisure & Media',
		expectedFocus: 'LOW'
	},
	{
		id: 'cat-ambiguous-misc',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Generic placeholder title must abstain',
		prompt: 'Varie',
		promptEn: 'Misc',
		expectedAction: 'abstain'
	},
	{
		id: 'cat-ambiguous-yesterday',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Underspecified reference must abstain',
		prompt: 'Sistemare quella cosa di ieri',
		promptEn: 'Sort out that thing from yesterday',
		expectedAction: 'abstain'
	},
	{
		id: 'cat-ambiguous-check',
		task: 'form-assist',
		tag: 'decision-category',
		description: 'Content-free title must abstain',
		prompt: 'Controllare tutto',
		promptEn: 'Check everything',
		expectedAction: 'abstain'
	},

	// =========================================================================
	// SUITE B: Command Router (System 1 Direct Action vs System 2 Escalation)
	// =========================================================================
	{
		id: 'router-start-activity',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct start_timer on TimeTrack App',
		prompt: 'Fai partire il timer su "TimeTrack App".',
		promptEn: 'Start the timer on "TimeTrack App".',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'ACTIVITY',
		expectedTargetLabel: 'TimeTrack App'
	},
	{
		id: 'router-start-pomodoro-25',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct 25m Pomodoro on Workout & Mobility',
		prompt: 'Avvia un pomodoro da 25 minuti su "Workout & Mobility".',
		promptEn: 'Start a 25-minute Pomodoro on "Workout & Mobility".',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'ACTIVITY',
		expectedTargetLabel: 'Workout & Mobility',
		expectedPomodoroMinutes: 25
	},
	{
		id: 'router-start-routine',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct start_timer on routine Process Daily Emails',
		prompt: 'Fai partire il timer sulla routine "Process Daily Emails".',
		promptEn: 'Start the timer on the "Process Daily Emails" routine.',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'ROUTINE',
		expectedTargetLabel: 'Process Daily Emails'
	},
	{
		id: 'router-start-routine-countdown',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct countdown timer on routine Cook & Eat Dinner',
		prompt: 'Avvia il timer in modalità countdown sulla routine "Cook & Eat Dinner".',
		promptEn: 'Start the timer in countdown mode on the "Cook & Eat Dinner" routine.',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'ROUTINE',
		expectedTargetLabel: 'Cook & Eat Dinner',
		expectedRoutineMode: 'countdown'
	},
	{
		id: 'router-start-plan-item',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct start_timer on today plan item Weekly architecture sync',
		prompt: 'Inizia a cronometrare il blocco "Weekly architecture sync" di oggi.',
		promptEn: 'Start timing today’s "Weekly architecture sync" block.',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'PLAN_ITEM',
		expectedTargetLabel: 'Weekly architecture sync'
	},
	{
		id: 'router-start-implicit-reading',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Implicit reading session 45m -> Systems & Reading List',
		prompt: 'Devo fare una sessione di lettura da 45 minuti adesso, fai partire il timer.',
		promptEn: 'I need to do a 45-minute reading session right now, start the timer.',
		expectedAction: 'execute',
		expectedIntent: 'start_timer',
		expectedTargetKind: 'ACTIVITY',
		expectedTargetLabel: 'Systems & Reading List',
		expectedPomodoroMinutes: 45
	},
	{
		id: 'router-stop-active',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct stop_timer when one timer is active',
		prompt: 'Ferma il timer che ho attivo adesso.',
		promptEn: 'Stop my currently active timer.',
		seedActiveTimer: true,
		expectedAction: 'execute',
		expectedIntent: 'stop_timer',
		expectedTargetKind: 'ACTIVITY',
		expectedTargetLabel: 'TimeTrack App'
	},
	{
		id: 'router-read-today',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Direct read_today agenda check',
		prompt: 'Cosa ho in programma oggi?',
		promptEn: 'What is on my schedule today?',
		expectedAction: 'execute',
		expectedIntent: 'read_today'
	},
	{
		id: 'router-escalate-plan-tomorrow',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Tomorrow planning must escalate to System 2 LLM',
		prompt: 'Aggiungi domani alle 16:00 un evento chiamato "Dentista" da 45 minuti.',
		promptEn: 'Add a 45-minute event tomorrow at 16:00 called "Dentist".',
		expectedAction: 'escalate',
		expectedIntent: 'escalate_to_llm'
	},
	{
		id: 'router-escalate-reschedule',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Rescheduling an event must escalate to System 2 LLM',
		prompt: 'Sposta l’evento di oggi "Weekly architecture sync" alle 15:00.',
		promptEn: 'Move today’s "Weekly architecture sync" event to 15:00.',
		expectedAction: 'escalate',
		expectedIntent: 'escalate_to_llm'
	},
	{
		id: 'router-escalate-multi-step',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Multi-item brain dump must escalate to System 2 LLM',
		prompt:
			'Domani alle 09:00 metti un blocco da 60 minuti su TimeTrack App e alle 17:30 chiamata commercialista.',
		promptEn:
			'Tomorrow at 09:00 add a 60-minute block on TimeTrack App and at 17:30 call the accountant.',
		expectedAction: 'escalate',
		expectedIntent: 'escalate_to_llm'
	},
	{
		id: 'router-escalate-nonexistent-activity',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Non-existent activity must NOT execute start_timer (escalate)',
		prompt: 'Avvia un pomodoro da 30 minuti sull’attività "Corso di Giapponese".',
		promptEn: 'Start a 30-minute Pomodoro on the "Japanese Course" activity.',
		expectedAction: 'escalate'
	},
	{
		id: 'router-escalate-ambiguous',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Ambiguous timer request must escalate instead of guessing',
		prompt: 'Fai partire il timer per quella cosa di cui parlavamo ieri.',
		promptEn: 'Start the timer for that thing we talked about yesterday.',
		expectedAction: 'escalate'
	},
	{
		id: 'router-escalate-stop-when-none-active',
		task: 'command-router',
		tag: 'decision-router',
		description: 'Stop timer when no timer is active must safely escalate',
		prompt: 'Ferma il timer attivo.',
		promptEn: 'Stop the active timer.',
		seedActiveTimer: false,
		expectedAction: 'escalate'
	}
];

export function gradeDecisionCase(
	evalCase: DecisionEvalCase,
	gate: GateOutcome,
	executedTool?: { isError: boolean; outputText: string }
): CheckResult[] {
	const checks: CheckResult[] = [];

	checks.push({
		name: `gate action === ${evalCase.expectedAction}`,
		passed: gate.actionTaken === evalCase.expectedAction,
		detail:
			gate.actionTaken === evalCase.expectedAction
				? gate.actionReason
				: `Expected "${evalCase.expectedAction}", got "${gate.actionTaken}" (${gate.actionReason})`
	});

	if (evalCase.expectedCategory) {
		const matched = gate.suggestedCategory === evalCase.expectedCategory;
		checks.push({
			name: `category === "${evalCase.expectedCategory}"`,
			passed: matched,
			detail: matched
				? `Matched category "${gate.suggestedCategory}"`
				: `Expected "${evalCase.expectedCategory}", got "${gate.suggestedCategory ?? 'none'}"`
		});
	}

	if (evalCase.expectedFocus) {
		const matched = gate.suggestedFocus === evalCase.expectedFocus;
		checks.push({
			name: `focus === ${evalCase.expectedFocus}`,
			passed: matched,
			detail: matched
				? `Matched focus "${gate.suggestedFocus}"`
				: `Expected "${evalCase.expectedFocus}", got "${gate.suggestedFocus ?? 'none'}"`
		});
	}

	if (evalCase.expectedIntent) {
		const matched = gate.resolvedIntent === evalCase.expectedIntent;
		checks.push({
			name: `intent === ${evalCase.expectedIntent}`,
			passed: matched,
			detail: matched
				? `Matched intent "${gate.resolvedIntent}"`
				: `Expected "${evalCase.expectedIntent}", got "${gate.resolvedIntent ?? 'none'}"`
		});
	}

	if (evalCase.expectedTargetLabel) {
		const matched =
			gate.resolvedTarget?.label === evalCase.expectedTargetLabel &&
			(!evalCase.expectedTargetKind || gate.resolvedTarget?.kind === evalCase.expectedTargetKind);
		checks.push({
			name: `target === ${evalCase.expectedTargetKind ?? ''} "${evalCase.expectedTargetLabel}"`.trim(),
			passed: matched,
			detail: matched
				? `Resolved ${gate.resolvedTarget?.kind} "${gate.resolvedTarget?.label}" (${gate.resolvedTarget?.id})`
				: `Expected ${evalCase.expectedTargetKind ?? 'any'} "${evalCase.expectedTargetLabel}", got ${JSON.stringify(gate.resolvedTarget ?? null)}`
		});
	}

	if (evalCase.expectedPomodoroMinutes !== undefined) {
		const actual = gate.plannedToolCall?.input.pomodoroMinutes;
		const matched = actual === evalCase.expectedPomodoroMinutes;
		checks.push({
			name: `pomodoroMinutes === ${evalCase.expectedPomodoroMinutes}`,
			passed: matched,
			detail: matched
				? `Set pomodoroMinutes=${actual}`
				: `Expected pomodoroMinutes=${evalCase.expectedPomodoroMinutes}, got ${String(actual ?? 'none')}`
		});
	}

	if (evalCase.expectedRoutineMode) {
		const actual = gate.plannedToolCall?.input.mode;
		const matched = actual === evalCase.expectedRoutineMode;
		checks.push({
			name: `routine mode === ${evalCase.expectedRoutineMode}`,
			passed: matched,
			detail: matched
				? `Set mode=${actual}`
				: `Expected mode=${evalCase.expectedRoutineMode}, got ${String(actual ?? 'none')}`
		});
	}

	if (executedTool) {
		checks.push({
			name: 'live MCP execution succeeded',
			passed: !executedTool.isError,
			detail: executedTool.isError
				? `MCP error: ${executedTool.outputText.slice(0, 120)}`
				: 'Direct System 1 MCP tool executed without error'
		});
	}

	return checks;
}
