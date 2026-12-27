import type { DecisionQuestionAnswer } from '#lib/domain/ai/decision-types.js';
import type { AiTraceEvent, DecisionAnswerTrace, DecisionScoreEntry } from './types.js';

const MAX_SCORES_PER_QUESTION = 6;

function pct(prob: number): string {
	return `${Math.round(prob * 100)}%`;
}

/**
 * Converts raw Decision Model answers into human-readable traces, resolving opaque IDs
 * (like `activity:<uuid>` or category UUIDs) to display labels and sorting top probabilities.
 */
export function buildAnswerTraces(
	answers: Record<string, DecisionQuestionAnswer>,
	labelLookup?: ReadonlyMap<string, string>
): Record<string, DecisionAnswerTrace> {
	const result: Record<string, DecisionAnswerTrace> = {};

	for (const [id, ans] of Object.entries(answers)) {
		const rawScores = ans.scores ?? {};
		const topScores: DecisionScoreEntry[] = Object.entries(rawScores)
			.map(([key, probability]) => ({
				key,
				...(labelLookup?.has(key) ? { label: labelLookup.get(key) } : {}),
				probability
			}))
			.sort((a, b) => b.probability - a.probability)
			.slice(0, MAX_SCORES_PER_QUESTION);

		const selectedLabel = labelLookup?.get(ans.selected);
		result[id] = {
			id,
			type: ans.type,
			selected: ans.selected,
			...(selectedLabel ? { selectedLabel } : {}),
			confidence: ans.confidence,
			...(ans.numericValue !== undefined ? { numericValue: ans.numericValue } : {}),
			topScores
		};
	}

	return result;
}

function formatSingleAnswer(ans: DecisionAnswerTrace): string {
	if (ans.type === 'noul') {
		return `${ans.id}=${pct(ans.numericValue ?? 0)}`;
	}
	const display = ans.selectedLabel ?? ans.selected;
	const runnerUp = ans.topScores.find((s) => s.key !== ans.selected && s.probability >= 0.1);
	const runnerUpHint = runnerUp
		? ` [2nd: ${runnerUp.label ?? runnerUp.key} ${pct(runnerUp.probability)}]`
		: '';
	return `${ans.id}=${display}(${pct(ans.confidence)})${runnerUpHint}`;
}

/**
 * Produces a concise multi-line server log block for quick debugging in the terminal.
 */
export function formatTraceForConsole(event: AiTraceEvent): string {
	if (event.kind === 'decision.intent_router') {
		const statusLabel =
			event.outcome === 'execute'
				? `EXECUTE ${event.action?.type}(${event.action?.target.label})`
				: `ESCALATE (${event.reason ?? 'unknown'})`;
		const lines = [
			`[AI Trace] System 1 intent-router -> ${statusLabel} · ${event.latencyMs}ms · ${event.model}`,
			`  prompt: ${JSON.stringify(event.prompt)}`
		];
		const answerParts = Object.values(event.answers).map(formatSingleAnswer);
		if (answerParts.length > 0) {
			lines.push(`  answers: ${answerParts.join(' | ')}`);
		}
		if (event.error) {
			lines.push(`  error: ${event.error}`);
		}
		return lines.join('\n');
	}

	if (event.kind === 'decision.form_assist') {
		const summary = event.suggested
			? [
					event.suggested.categoryName ? `cat=${event.suggested.categoryName}` : null,
					event.suggested.focusLevel ? `focus=${event.suggested.focusLevel}` : null,
					event.suggested.estimatedMinutes ? `est=${event.suggested.estimatedMinutes}m` : null
				]
					.filter(Boolean)
					.join(', ') || 'none'
			: event.status;
		const lines = [
			`[AI Trace] System 1 form-assist (${event.target}) -> ${summary} · ${event.latencyMs}ms · ${event.model}`,
			`  title: ${JSON.stringify(event.title)}`
		];
		const answerParts = Object.values(event.answers).map(formatSingleAnswer);
		if (answerParts.length > 0) {
			lines.push(`  answers: ${answerParts.join(' | ')}`);
		}
		if (event.error) {
			lines.push(`  error: ${event.error}`);
		}
		return lines.join('\n');
	}

	// llm.chat
	const statusLabel = event.error ? 'ERROR' : event.mutated ? 'OK (mutated)' : 'OK';
	const tokLabel = `${event.usage.inputTokens}in/${event.usage.outputTokens}out tok`;
	const lines = [
		`[AI Trace] System 2 llm-chat -> ${statusLabel} · ${event.latencyMs}ms · ${event.model} · ${tokLabel}`,
		`  prompt: ${JSON.stringify(event.lastUserPrompt)}`
	];
	if (event.toolCalls.length > 0) {
		const toolSummary = event.toolCalls
			.map((tc) => `${tc.toolName}(${tc.isError ? 'ERR' : 'ok'}, ${tc.durationMs}ms)`)
			.join(' -> ');
		lines.push(`  tools: ${toolSummary}`);
	}
	if (event.error) {
		lines.push(`  error: ${event.error}`);
	}
	return lines.join('\n');
}
