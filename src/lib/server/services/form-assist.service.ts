import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activities, categories } from '#lib/server/db/schema.js';
import {
	applyFormAssistGate,
	buildFormAssistQuestionSpec,
	type FormAssistCategoryOption,
	type FormAssistDecisionResult,
	type FormAssistTarget
} from '#lib/domain/ai/form-assist.js';
import type { DecisionProviderConfig } from '#lib/schemas/ai.js';
import {
	createResolvedDecisionProvider,
	DecisionProviderNotConfiguredError,
	resolveDecisionConfig,
	type ResolvedDecisionConfig
} from '#lib/server/ai/decision/config.js';
import type { DecisionProvider } from '#lib/server/ai/decision/provider.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';
import {
	buildAnswerTraces,
	createSpanId,
	createTraceId,
	recordAiTrace
} from '#lib/server/ai/telemetry/index.js';
import type { DecryptedUserAiSettings } from '#lib/server/services/ai-settings.service.js';

export { DecisionProviderNotConfiguredError, resolveDecisionConfig, type ResolvedDecisionConfig };

export interface SuggestActivityFieldsResult extends FormAssistDecisionResult {
	latencyMs: number;
}

export interface DecisionHealthResult {
	resolved: { model: string; source: 'byok' | 'server_default' | 'unconfigured' };
	decision: { ok: boolean; latencyMs?: number; error?: string };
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
	const target: FormAssistTarget = input.target ?? 'activity';
	const traceId = createTraceId();
	const spanId = createSpanId();
	const startedAtMs = Date.now();
	const startedAt = performance.now();

	try {
		const categoryOptions = await loadUserCategoryOptions(userId);
		const spec = buildFormAssistQuestionSpec(input, categoryOptions);
		const response = await provider.evaluate(spec);
		const endedAtMs = Date.now();
		const decision = applyFormAssistGate(response.answers, categoryOptions);

		const categoryLabels = new Map(categoryOptions.map((c) => [c.id, c.name]));
		recordAiTrace({
			kind: 'decision.form_assist',
			traceId,
			spanId,
			startedAtMs,
			endedAtMs,
			timestamp: new Date(endedAtMs).toISOString(),
			userId,
			model: response.model,
			latencyMs: response.latencyMs,
			target,
			title: input.title,
			status: decision.status,
			suggested: {
				categoryName: decision.categoryName,
				focusLevel: decision.focusLevel,
				estimatedMinutes: decision.estimatedMinutes
			},
			answers: buildAnswerTraces(response.answers, categoryLabels)
		});

		return {
			...decision,
			latencyMs: response.latencyMs
		};
	} catch (err) {
		const endedAtMs = Date.now();
		recordAiTrace({
			kind: 'decision.form_assist',
			traceId,
			spanId,
			startedAtMs,
			endedAtMs,
			timestamp: new Date(endedAtMs).toISOString(),
			userId,
			model: provider.model,
			latencyMs: Math.round(performance.now() - startedAt),
			target,
			title: input.title,
			status: 'error',
			answers: {},
			error: sanitizeUpstreamError(err, 'Form assist request failed')
		});
		throw err;
	}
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
