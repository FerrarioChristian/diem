import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TokenScopeProfile } from './env.js';

export interface AgentProfile {
	id: string;
	description: string;
	tokenScope: TokenScopeProfile;
	/** Optional client-side whitelist on top of the MCP server's scope filtering */
	allowedTools?: string[];
	/** Prompt file under eval/prompts/ (e.g. "concise.md") */
	promptFile: string;
	systemPrompt: string;
	temperature?: number;
	maxSteps?: number;
	/** Optional Qwen3/Gemma4 chat_template_kwargs.enable_thinking toggle */
	enableThinking?: boolean;
}

const PROMPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'prompts');
const promptCache = new Map<string, string>();

export function loadPromptFile(filename: string): string {
	const cached = promptCache.get(filename);
	if (cached !== undefined) return cached;
	const fullPath = path.join(PROMPTS_DIR, filename);
	const content = readFileSync(fullPath, 'utf8').trim();
	promptCache.set(filename, content);
	return content;
}

interface ProfileDef extends Omit<AgentProfile, 'systemPrompt'> {}

const PROFILE_DEFS: Record<string, ProfileDef> = {
	'read-concise': {
		id: 'read-concise',
		description: 'Read-only scope (4 tools) with concise system prompt',
		tokenScope: 'read',
		promptFile: 'concise.md',
		temperature: 0,
		maxSteps: 4
	},
	'timer-concise': {
		id: 'timer-concise',
		description: 'Read + Timer scope (6 tools) with concise system prompt',
		tokenScope: 'timer',
		promptFile: 'concise.md',
		temperature: 0,
		maxSteps: 5
	},
	'full-concise': {
		id: 'full-concise',
		description: 'Full scope (8 tools: read + timer + plan) with concise system prompt',
		tokenScope: 'full',
		promptFile: 'concise.md',
		temperature: 0,
		maxSteps: 6
	},
	'full-fast': {
		id: 'full-fast',
		description: 'Full scope (8 tools) with concise prompt and thinking disabled',
		tokenScope: 'full',
		promptFile: 'concise.md',
		temperature: 0,
		maxSteps: 6,
		enableThinking: false
	},
	'full-strict': {
		id: 'full-strict',
		description: 'Full scope (8 tools) with strict schema & anti-hallucination prompt',
		tokenScope: 'full',
		promptFile: 'strict.md',
		temperature: 0,
		maxSteps: 6
	}
};

export const PROFILES: Record<string, AgentProfile> = Object.fromEntries(
	Object.entries(PROFILE_DEFS).map(([id, def]) => [
		id,
		{
			...def,
			systemPrompt: loadPromptFile(def.promptFile)
		}
	])
);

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
