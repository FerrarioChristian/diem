import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import {
	applyFormAssistGate,
	buildFormAssistQuestionSpec,
	type FormAssistCategoryOption,
	type FormAssistDecisionResult,
	type FormAssistTarget
} from '#lib/domain/form-assist.js';
import type { DecisionProviderConfig } from '#lib/schemas/ai.js';
import { createDecisionProvider, type DecisionProvider } from '#lib/server/ai/decision/provider.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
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

export interface SuggestActivityFieldsResult extends FormAssistDecisionResult {
	latencyMs: number;
}

export interface DecisionHealthResult {
	resolved: { model: string; source: 'byok' | 'server_default' | 'unconfigured' };
	decision: { ok: boolean; latencyMs?: number; error?: string };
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
	const userKey = override?.apiKey?.trim() || saved?.decisionApiKey?.trim() || '';
	const userModel = override?.model?.trim() || saved?.decisionModel?.trim() || '';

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

function createResolvedDecisionProvider(resolved: ResolvedDecisionConfig): DecisionProvider {
	if (!resolved.apiKey) {
		throw new DecisionProviderNotConfiguredError();
	}
	return createDecisionProvider({
		kind: 'gemini',
		apiKey: resolved.apiKey,
		model: resolved.model
	});
}

async function loadUserCategoryOptions(userId: string): Promise<FormAssistCategoryOption[]> {
	const [userCategories, userActivities] = await Promise.all([
		db
			.select({ id: categories.id, name: categories.name })
			.from(categories)
			.where(eq(categories.userId, userId))
			.orderBy(asc(categories.name)),
		db
			.select({ name: activities.name, categoryId: activities.categoryId })
			.from(activities)
			.where(and(eq(activities.userId, userId), isNull(activities.archivedAt)))
			.orderBy(asc(activities.name))
	]);

	const activitiesByCategory = new Map<string, string[]>();
	for (const act of userActivities) {
		if (!act.categoryId) continue;
		const list = activitiesByCategory.get(act.categoryId) ?? [];
		list.push(act.name);
		activitiesByCategory.set(act.categoryId, list);
	}

	return userCategories.map((cat) => ({
		id: cat.id,
		name: cat.name,
		sampleActivities: activitiesByCategory.get(cat.id) ?? []
	}));
}

/**
 * Application service for System 1 Form Assist.
 * Uses the user's saved BYOK key first, falling back to an optional server default if configured.
 */
export async function suggestFormFields(
	userId: string,
	input: { target?: FormAssistTarget; title: string; description?: string },
	savedSettings?: DecryptedUserAiSettings,
	providerOverride?: DecisionProvider
): Promise<SuggestActivityFieldsResult> {
	const provider =
		providerOverride ?? createResolvedDecisionProvider(resolveDecisionConfig(savedSettings));
	const categoryOptions = await loadUserCategoryOptions(userId);
	const spec = buildFormAssistQuestionSpec(input, categoryOptions);
	const response = await provider.evaluate(spec);
	const decision = applyFormAssistGate(response.answers, categoryOptions);

	return {
		...decision,
		latencyMs: response.latencyMs
	};
}

/**
 * Lightweight health check for the Decision Model (1 tiny noul question).
 */
export async function checkDecisionProviderHealth(
	savedSettings?: DecryptedUserAiSettings,
	override?: DecisionProviderConfig
): Promise<DecisionHealthResult> {
	const resolved = resolveDecisionConfig(savedSettings, override);
	if (!resolved.apiKey) {
		return {
			resolved: { model: resolved.model, source: resolved.source },
			decision: {
				ok: false,
				error: new DecisionProviderNotConfiguredError().message
			}
		};
	}

	try {
		const provider = createResolvedDecisionProvider(resolved);
		const res = await provider.evaluate({
			input: 'ping',
			questions: {
				ok: {
					type: 'noul',
					instructions: 'Is this a valid health check?'
				}
			}
		});
		return {
			resolved: { model: resolved.model, source: resolved.source },
			decision: { ok: true, latencyMs: res.latencyMs }
		};
	} catch (err) {
		return {
			resolved: { model: resolved.model, source: resolved.source },
			decision: {
				ok: false,
				error: sanitizeUpstreamError(err, 'Decision model health check failed')
			}
		};
	}
}
