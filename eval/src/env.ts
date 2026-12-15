import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type TokenScopeProfile = 'read' | 'timer' | 'full';

export interface EvalEnv {
	evalDir: string;
	mcpUrl: string;
	llmBaseUrl: string;
	llmModel: string;
	llmApiKey: string;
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
	const evalDir = path.resolve(import.meta.dir, '..');
	const fileVars = parseEnvFile(path.join(evalDir, '.env.eval'));

	const get = (key: string, fallback = ''): string => process.env[key] ?? fileVars[key] ?? fallback;

	return {
		evalDir,
		mcpUrl: get('EVAL_MCP_URL', 'http://127.0.0.1:3002/mcp'),
		llmBaseUrl: get('LLM_BASE_URL', 'http://127.0.0.1:8080/v1'),
		llmModel: get('LLM_MODEL', 'qwen3-8b'),
		llmApiKey: get('LLM_API_KEY', 'local-no-key'),
		tokens: {
			read: get('EVAL_TOKEN_READ'),
			timer: get('EVAL_TOKEN_TIMER'),
			full: get('EVAL_TOKEN_FULL')
		}
	};
}
