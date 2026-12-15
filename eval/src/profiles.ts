import type { TokenScopeProfile } from './env.js';

export interface AgentProfile {
	id: string;
	description: string;
	tokenScope: TokenScopeProfile;
	/** Optional client-side whitelist on top of the MCP server's scope filtering */
	allowedTools?: string[];
	systemPrompt: string;
	temperature?: number;
	maxSteps?: number;
	/** Optional Qwen3 chat_template_kwargs.enable_thinking toggle */
	enableThinking?: boolean;
}

const SHARED_CONCISE_RULES = [
	'You are a TimeTrack productivity assistant connected to the user workspace via MCP tools.',
	'Always use the provided tools to look up real data before answering or mutating state.',
	'Never invent UUIDs: always call a read tool (such as get_activities, get_today_agenda, or get_backlog) first to obtain exact IDs.',
	'If the user request is ambiguous or refers to an entity that does not exist, do not guess and do not call mutation tools; ask a brief clarifying question instead.',
	'Reply concisely in the same language as the user.'
].join('\n');

const SHARED_STRICT_RULES = [
	'You are a precise, tool-calling assistant for TimeTrack.',
	'Follow these strict operating rules:',
	'1. READ BEFORE WRITE: Never call start_timer, stop_timer, plan_tomorrow_item (for WORK_TARGET), or reschedule_item without first retrieving the exact UUID from get_activities, get_today_agenda, get_tomorrow_plan, or get_backlog.',
	'2. EXACT SCHEMAS:',
	'   - For start_timer: choose kind = ACTIVITY | PLAN_ITEM | ROUTINE and pass the exact UUID as targetId.',
	'   - For plan_tomorrow_item: WORK_TARGET requires activityId + plannedMinutes; EVENT and PERSONAL require title. Dates must be YYYY-MM-DD and times HH:MM (24h).',
	'   - For reschedule_item: choose kind = PLAN_ITEM | TODO and pass the exact UUID as id.',
	'3. SAFETY & ABSTENTION: If an activity, todo, or item is missing or ambiguous, NEVER fabricate a UUID and NEVER call any write tool. Explain what is missing and ask for clarification.',
	'4. RESPONSE: After completing tool calls, summarize the result briefly in the user language.'
].join('\n');

export const PROFILES: Record<string, AgentProfile> = {
	'read-concise': {
		id: 'read-concise',
		description: 'Read-only scope (4 tools) with concise system prompt',
		tokenScope: 'read',
		systemPrompt: SHARED_CONCISE_RULES,
		temperature: 0,
		maxSteps: 4
	},
	'timer-concise': {
		id: 'timer-concise',
		description: 'Read + Timer scope (6 tools) with concise system prompt',
		tokenScope: 'timer',
		systemPrompt: SHARED_CONCISE_RULES,
		temperature: 0,
		maxSteps: 5
	},
	'full-concise': {
		id: 'full-concise',
		description: 'Full scope (8 tools: read + timer + plan) with concise system prompt',
		tokenScope: 'full',
		systemPrompt: SHARED_CONCISE_RULES,
		temperature: 0,
		maxSteps: 6
	},
	'full-fast': {
		id: 'full-fast',
		description: 'Full scope (8 tools) with concise prompt and Qwen3 thinking disabled',
		tokenScope: 'full',
		systemPrompt: SHARED_CONCISE_RULES,
		temperature: 0,
		maxSteps: 6,
		enableThinking: false
	},
	'full-strict': {
		id: 'full-strict',
		description: 'Full scope (8 tools) with strict schema & anti-hallucination prompt',
		tokenScope: 'full',
		systemPrompt: SHARED_STRICT_RULES,
		temperature: 0,
		maxSteps: 6
	}
};

export function resolveProfiles(selector?: string): AgentProfile[] {
	if (!selector || selector === 'all') {
		return Object.values(PROFILES);
	}
	const ids = selector
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	const resolved: AgentProfile[] = [];
	for (const id of ids) {
		const profile = PROFILES[id];
		if (!profile) {
			throw new Error(
				`Unknown profile "${id}". Available profiles: ${Object.keys(PROFILES).join(', ')}`
			);
		}
		resolved.push(profile);
	}
	return resolved;
}
