import type { DecisionProviderConfig } from '#lib/schemas/ai.js';
import { createDecisionProvider, type DecisionProvider } from './provider.js';
import {
	getServerAiDefaults,
	type DecryptedUserAiSettings
} from '#lib/server/services/ai-settings.service.js';

export class DecisionProviderNotConfiguredError extends Error {
	constructor() {
		super(
			'Decision model API key missing. Add your Google AI Studio API key in Settings -> AI & MCP Tokens.'
		);
		this.name = 'DecisionProviderNotConfiguredError';
	}
}

export interface ResolvedDecisionConfig {
	apiKey: string;
	model: string;
	source: 'byok' | 'server_default' | 'unconfigured';
}

/**
 * Resolves effective Decision Model credentials in priority order:
 * 1. User's BYOK key (explicit preview override or saved encrypted DB key)
 * 2. Optional server-level default (`GEMINI_API_KEY` — empty by default, ready for future
 *    hosted/subscription tier with rate-limiting)
 */
export function resolveDecisionConfig(
	saved?: DecryptedUserAiSettings,
	override?: DecisionProviderConfig
): ResolvedDecisionConfig {
	const defaults = getServerAiDefaults();
	const useCustom = override?.useCustom ?? saved?.decisionUseCustom ?? false;
	const userKey = useCustom ? override?.apiKey?.trim() || saved?.decisionApiKey?.trim() || '' : '';
	const userModel = useCustom ? override?.model?.trim() || saved?.decisionModel?.trim() || '' : '';

	if (userKey) {
		return {
			apiKey: userKey,
			model: userModel || defaults.decisionModel,
			source: 'byok'
		};
	}

	if (defaults.decisionApiKey) {
		return {
			apiKey: defaults.decisionApiKey,
			model: userModel || defaults.decisionModel,
			source: 'server_default'
		};
	}

	return {
		apiKey: '',
		model: userModel || defaults.decisionModel,
		source: 'unconfigured'
	};
}

/**
 * Creates a configured DecisionProvider from resolved credentials,
 * or throws `DecisionProviderNotConfiguredError` when no API key is available.
 */
export function createResolvedDecisionProvider(resolved: ResolvedDecisionConfig): DecisionProvider {
	if (!resolved.apiKey) {
		throw new DecisionProviderNotConfiguredError();
	}
	return createDecisionProvider({
		kind: 'gemini',
		apiKey: resolved.apiKey,
		model: resolved.model
	});
}
