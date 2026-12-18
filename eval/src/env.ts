import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type TokenScopeProfile = 'read' | 'timer' | 'full';

export interface EvalEnv {
	evalDir: string;
	mcpUrl: string;
	llmBaseUrl: string;
	llmModel: string;
	llmApiKey: string;
	geminiApiKey: string;
	decisionModel: string;
	tokens: Record<TokenScopeProfile, string>;
}

function parseEnvFile(filePath: string): Record<string, string> {
	const out: Record<string, string> = {};
	if (!existsSync(filePath)) return out;
	for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const eqIdx = line.indexOf('=');
		if (eqIdx === -1) continue;
		const key = line.slice(0, eqIdx).trim();
		let val = line.slice(eqIdx + 1).trim();
		if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
			val = val.slice(1, -1);
		}
		out[key] = val;
	}
	return out;
}

export function loadEvalEnv(): EvalEnv {
	const currentDir = path.dirname(fileURLToPath(import.meta.url));
	const evalDir = path.resolve(currentDir, '..');
	const fileVars = parseEnvFile(path.join(evalDir, '.env.eval'));

	const get = (key: string, fallback = ''): string => process.env[key] ?? fileVars[key] ?? fallback;

	return {
		evalDir,
		mcpUrl: get('EVAL_MCP_URL', 'http://127.0.0.1:3002/mcp'),
		llmBaseUrl: get('LLM_BASE_URL', 'http://127.0.0.1:8080/v1'),
		llmModel: get('LLM_MODEL', 'qwen3-8b'),
		llmApiKey: get('LLM_API_KEY', 'local-no-key'),
		geminiApiKey: get('GEMINI_API_KEY'),
		decisionModel: get('DECISION_MODEL', 'gemini-decision-2'),
		tokens: {
			read: get('EVAL_TOKEN_READ'),
			timer: get('EVAL_TOKEN_TIMER'),
			full: get('EVAL_TOKEN_FULL')
		}
	};
}
