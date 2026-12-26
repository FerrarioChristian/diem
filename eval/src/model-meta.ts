import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ModelMetaEntry {
	paramsB: number;
	sizeGb: number;
	family: string;
}

export type ModelCatalog = Record<string, ModelMetaEntry>;

const MODELS_JSON_PATH = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'models.json'
);

let cachedCatalog: ModelCatalog | null = null;

/**
 * Loads shared model weight/family metadata from `eval/models.json` (lowercased keys).
 * Falls back cleanly to an empty catalog if the file is absent or unreadable.
 */
export function loadModelCatalog(): ModelCatalog {
	if (cachedCatalog) return cachedCatalog;
	if (!existsSync(MODELS_JSON_PATH)) {
		cachedCatalog = {};
		return cachedCatalog;
	}
	try {
		const raw = JSON.parse(readFileSync(MODELS_JSON_PATH, 'utf8')) as {
			models?: Record<string, ModelMetaEntry>;
		};
		const normalized: ModelCatalog = {};
		for (const [k, v] of Object.entries(raw.models ?? {})) {
			normalized[k.toLowerCase()] = v;
		}
		cachedCatalog = normalized;
		return cachedCatalog;
	} catch {
		cachedCatalog = {};
		return cachedCatalog;
	}
}

export function inferModelMeta(
	modelId: string,
	catalog: ModelCatalog = loadModelCatalog()
): ModelMetaEntry {
	const lower = String(modelId || '').toLowerCase();
	const exact = catalog[lower];
	if (exact) return exact;

	const paramMatch = lower.match(/(?:^|[-_/])e?(\d+(?:\.\d+)?)b(?:[-_.:]|$)/i);
	const paramsB = paramMatch ? Number(paramMatch[1]) : 0;
	const sizeGb = paramsB > 0 ? Math.round(paramsB * 0.65 * 10) / 10 : 4.0;

	let family = 'Altro';
	if (lower.includes('qwen4') || lower.includes('qwen-4')) family = 'Qwen 4';
	else if (lower.includes('qwen3.5')) family = 'Qwen 3.5';
	else if (lower.includes('qwen3')) family = 'Qwen 3';
	else if (lower.includes('qwen2.5')) family = 'Qwen 2.5';
	else if (lower.includes('gemma4') || lower.includes('gemma-4')) family = 'Gemma 4';
	else if (lower.includes('granite')) family = 'Granite';
	else if (lower.includes('ministral') || lower.includes('mistral')) family = 'Mistral';
	else if (lower.includes('llama')) family = 'Llama';
	else if (lower.includes('gemini')) family = 'Gemini';
	else if (lower.includes('lfm')) family = 'LFM';

	return { paramsB, sizeGb, family };
}
