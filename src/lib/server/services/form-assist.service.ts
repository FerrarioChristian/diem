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

export class DecisionProviderNotConfiguredError extends Error {
	constructor() {
		super(
			'Decision model API key missing. Add your own Google AI Studio API key in Settings -> AI & MCP Tokens.'
		);
		this.name = 'DecisionProviderNotConfiguredError';
	}
}

export interface SuggestActivityFieldsResult extends FormAssistDecisionResult {
	latencyMs: number;
}

export interface DecisionHealthResult {
	resolved: { model: string };
	decision: { ok: boolean; latencyMs?: number; error?: string };
}

const DEFAULT_DECISION_MODEL = 'gemini-decision-2';

export function resolveDecisionConfig(config?: DecisionProviderConfig): {
	apiKey: string;
	model: string;
} {
	return {
		apiKey: config?.apiKey?.trim() ?? '',
		model: config?.model?.trim() || DEFAULT_DECISION_MODEL
	};
}

function createUserDecisionProvider(config?: DecisionProviderConfig): DecisionProvider {
	const { apiKey, model } = resolveDecisionConfig(config);
	if (!apiKey) {
		throw new DecisionProviderNotConfiguredError();
	}
	return createDecisionProvider({ kind: 'gemini', apiKey, model });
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
 * Application service for System 1 Form Assist (strictly BYOK — no server-level key fallback).
 */
export async function suggestFormFields(
	userId: string,
	input: { target?: FormAssistTarget; title: string; description?: string },
	config?: DecisionProviderConfig,
	providerOverride?: DecisionProvider
): Promise<SuggestActivityFieldsResult> {
	const provider = providerOverride ?? createUserDecisionProvider(config);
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
 * Lightweight health check for the user's Decision Model API key (1 tiny noul question).
 */
export async function checkDecisionProviderHealth(
	config?: DecisionProviderConfig
): Promise<DecisionHealthResult> {
	const resolved = resolveDecisionConfig(config);
	if (!resolved.apiKey) {
		return {
			resolved: { model: resolved.model },
			decision: {
				ok: false,
				error: new DecisionProviderNotConfiguredError().message
			}
		};
	}

	try {
		const provider = createUserDecisionProvider(config);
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
			resolved: { model: resolved.model },
			decision: { ok: true, latencyMs: res.latencyMs }
		};
	} catch (err) {
		return {
			resolved: { model: resolved.model },
			decision: {
				ok: false,
				error: err instanceof Error ? err.message : 'Decision model health check failed'
			}
		};
	}
}
