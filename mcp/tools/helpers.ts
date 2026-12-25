import type { z } from 'zod';
import { diffDays } from '#lib/utils/date.js';

export interface McpToolErrorResult {
	[key: string]: unknown;
	isError: true;
	content: [{ type: 'text'; text: string }];
}

export function mcpError(text: string): McpToolErrorResult {
	return {
		isError: true,
		content: [{ type: 'text', text }]
	};
}

/**
 * Validates that `targetDate` falls within `[minDelta, maxDelta]` days of `referenceDate`.
 * Returns an MCP error result when out of bounds, or `null` when valid.
 */
export function assertDateInWindow(params: {
	targetDate: string;
	referenceDate: string;
	minDelta: number;
	maxDelta: number;
	windowLabel: string;
}): McpToolErrorResult | null {
	const { targetDate, referenceDate, minDelta, maxDelta, windowLabel } = params;
	const delta = diffDays(referenceDate, targetDate);
	if (delta < minDelta || delta > maxDelta) {
		const minLabel = minDelta === 0 ? referenceDate : `${minDelta > 0 ? '+' : ''}${minDelta} days`;
		const maxLabel = maxDelta === 0 ? referenceDate : `+${maxDelta} days`;
		return mcpError(
			`Date "${targetDate}" is outside the allowed ${windowLabel} window (${minLabel} to ${maxLabel} relative to ${referenceDate}).`
		);
	}
	return null;
}

/**
 * Formats up to 3 Zod validation issues with field paths so LLM clients can self-correct.
 */
export function formatZodIssues(issues: readonly z.core.$ZodIssue[], fallback: string): string {
	if (issues.length === 0) return fallback;
	return issues
		.slice(0, 3)
		.map((issue) => {
			const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
			return `${path}${issue.message}`;
		})
		.join('; ');
}

/**
 * Collects parameter names whose values were supplied by the caller but do not apply to the target kind.
 */
export function collectIgnoredParams(entries: Record<string, unknown>): string[] {
	return Object.entries(entries)
		.filter(([, value]) => value !== undefined)
		.map(([name]) => name);
}

export function formatIgnoredParamsNote(kind: string, ignoredParams: string[]): string {
	if (ignoredParams.length === 0) return '';
	return ` (ignored for ${kind}: ${ignoredParams.join(', ')})`;
}
