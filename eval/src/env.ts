import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnvFile } from './env-file.js';

export type TokenScopeProfile = 'read' | 'timer' | 'full';

export const DEFAULT_CONTEXT_LIMIT = 16384;

export interface RunnerConfig {
	id: string;
	baseUrl: string;
	apiKey: string;
	defaultModel?: string;
	/** Whether this runner supports llama-server Router Mode POST /models/unload */
	supportsUnload: boolean;
	/** Configured context window limit (tokens) for context-breakdown reporting */
	contextLimit: number;
}

export interface EvalEnv {
	evalDir: string;
	mcpUrl: string;
	llmBaseUrl: string;
	llmModel: string;
	llmApiKey: string;
	defaultRunner: string;
	runners: Record<string, RunnerConfig>;
	geminiApiKey: string;
	decisionModel: string;
	tokens: Record<TokenScopeProfile, string>;
}

function normalizeUrl(url: string): string {
	return url.trim().replace(/\/+$/, '');
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
	if (!val) return fallback;
	const parsed = Number.parseInt(val.trim(), 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolFlag(val: string | undefined, fallback: boolean): boolean {
	if (!val) return fallback;
	const lower = val.trim().toLowerCase();
	if (lower === 'true' || lower === '1' || lower === 'yes') return true;
	if (lower === 'false' || lower === '0' || lower === 'no') return false;
	return fallback;
}

export function loadEvalEnv(): EvalEnv {
	const currentDir = path.dirname(fileURLToPath(import.meta.url));
	const evalDir = path.resolve(currentDir, '..');
	const fileVars = parseEnvFile(path.join(evalDir, '.env.eval'));

	const merged: Record<string, string> = { ...fileVars };
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined) merged[k] = v;
	}

	const get = (key: string, fallback = ''): string => merged[key] ?? fallback;

	const llmBaseUrl = normalizeUrl(get('LLM_BASE_URL', 'http://127.0.0.1:8080/v1'));
	const llmModel = get('LLM_MODEL', 'qwen3-8b');
	const llmApiKey = get('LLM_API_KEY', 'local-no-key');

	const defaultContextLimit = parsePositiveInt(get('LLM_CONTEXT_LIMIT'), DEFAULT_CONTEXT_LIMIT);

	const runners: Record<string, RunnerConfig> = {
		'llama-cpp': {
			id: 'llama-cpp',
			baseUrl: llmBaseUrl,
			apiKey: llmApiKey,
			defaultModel: llmModel || undefined,
			supportsUnload: parseBoolFlag(get('LLAMA_SUPPORTS_UNLOAD'), true),
			contextLimit: parsePositiveInt(get('LLAMA_CONTEXT_LIMIT'), defaultContextLimit)
		}
	};

	const unslothBaseUrl = normalizeUrl(get('UNSLOTH_BASE_URL'));
	if (unslothBaseUrl) {
		runners.unsloth = {
			id: 'unsloth',
			baseUrl: unslothBaseUrl,
			apiKey: get('UNSLOTH_API_KEY', 'local-no-key'),
			defaultModel: get('UNSLOTH_MODEL') || llmModel || undefined,
			supportsUnload: parseBoolFlag(get('UNSLOTH_SUPPORTS_UNLOAD'), false),
			contextLimit: parsePositiveInt(get('UNSLOTH_CONTEXT_LIMIT'), defaultContextLimit)
		};
	}

	// Auto-discover any additional RUNNER_<NAME>_BASE_URL definitions
	for (const [key, val] of Object.entries(merged)) {
		const match = /^RUNNER_([A-Z0-9_]+)_BASE_URL$/.exec(key);
		if (!match || !val.trim()) continue;
		const envPrefix = `RUNNER_${match[1]}`;
		const id = match[1].toLowerCase().replaceAll('_', '-');
		runners[id] = {
			id,
			baseUrl: normalizeUrl(val),
			apiKey: get(`${envPrefix}_API_KEY`, 'local-no-key'),
			defaultModel: get(`${envPrefix}_MODEL`) || undefined,
			supportsUnload: parseBoolFlag(get(`${envPrefix}_SUPPORTS_UNLOAD`), false),
			contextLimit: parsePositiveInt(get(`${envPrefix}_CONTEXT_LIMIT`), defaultContextLimit)
		};
	}

	const defaultRunner = get('EVAL_DEFAULT_RUNNER', 'llama-cpp');

	return {
		evalDir,
		mcpUrl: normalizeUrl(get('EVAL_MCP_URL', 'http://127.0.0.1:3002/mcp')),
		llmBaseUrl,
		llmModel,
		llmApiKey,
		defaultRunner: runners[defaultRunner] ? defaultRunner : 'llama-cpp',
		runners,
		geminiApiKey: get('GEMINI_API_KEY'),
		decisionModel: get('DECISION_MODEL', 'gemini-decision-2'),
		tokens: {
			read: get('EVAL_TOKEN_READ'),
			timer: get('EVAL_TOKEN_TIMER'),
			full: get('EVAL_TOKEN_FULL')
		}
	};
}
