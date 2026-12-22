import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { activities, categories, dailyPlanItems, routines } from '#lib/server/db/schema.js';
import type { SessionUser } from '#lib/server/auth/session.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import {
	buildIntentRouterQuestionSpec,
	DEFAULT_INTENT_ROUTER_POLICY,
	evaluateIntentRouterGate,
	type IntentRouterActiveTimer,
	type IntentRouterContext
} from '#lib/domain/ai/intent-router.js';
import type { AiRouteCommandResponse } from '#lib/schemas/ai.js';
import {
	createResolvedDecisionProvider,
	resolveDecisionConfig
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
import { listActiveRoutineTimers } from '#lib/server/services/routine-timer.service.js';
import { listActiveSessions } from '#lib/server/services/session.service.js';

/**
 * Loads a lightweight, strictly userId-scoped workspace snapshot for System 1 command routing.
 * Deliberately avoids heavier Today dashboard computations (sleep, budget, stats).
 */
async function loadUserIntentRouterContext(user: SessionUser): Promise<IntentRouterContext> {
	const { activeDateStr } = resolveActiveDay(
		new Date(),
		user.timezone,
		user.wakeTime,
		user.bedTime
	);

	const [activityRows, routineRows, planRows, activeSessions, activeRoutineTimers] =
		await Promise.all([
			db
				.select({
					id: activities.id,
					name: activities.name,
					categoryName: categories.name,
					focusLevel: activities.focusLevel,
					description: activities.description,
					defaultEstimatedMinutes: activities.defaultEstimatedMinutes
				})
				.from(activities)
				.leftJoin(categories, eq(activities.categoryId, categories.id))
				.where(and(eq(activities.userId, user.id), isNull(activities.archivedAt)))
				.orderBy(desc(activities.isFavorite), asc(activities.name)),
			db
				.select({
					id: routines.id,
					name: routines.name,
					preferredTime: routines.preferredTime,
					focusLevel: routines.focusLevel,
					estimatedMinutes: routines.estimatedMinutes
				})
				.from(routines)
				.where(and(eq(routines.userId, user.id), isNull(routines.archivedAt)))
				.orderBy(asc(routines.name)),
			db
				.select({
					id: dailyPlanItems.id,
					title: dailyPlanItems.title,
					startTime: dailyPlanItems.startTime,
					itemType: dailyPlanItems.itemType,
					plannedMinutes: dailyPlanItems.plannedMinutes,
					activityId: dailyPlanItems.activityId,
					activityFocus: activities.focusLevel
				})
				.from(dailyPlanItems)
				.leftJoin(activities, eq(dailyPlanItems.activityId, activities.id))
				.where(
					and(
						eq(dailyPlanItems.userId, user.id),
						eq(dailyPlanItems.date, activeDateStr),
						eq(dailyPlanItems.completed, false)
					)
				)
				.orderBy(asc(dailyPlanItems.sortOrder), asc(dailyPlanItems.createdAt)),
			listActiveSessions(user.id),
			listActiveRoutineTimers(user.id)
		]);

	const activeTimers: IntentRouterActiveTimer[] = [];

	for (const session of activeSessions) {
		if (session.planItemId) {
			activeTimers.push({
				kind: 'PLAN_ITEM',
				targetId: session.planItemId,
				label: session.activityName,
				focusLevel: session.focusLevel
			});
		} else if (session.activityId) {
			activeTimers.push({
				kind: 'ACTIVITY',
				targetId: session.activityId,
				label: session.activityName,
				focusLevel: session.focusLevel
			});
		}
	}

	// Only actively ticking routine timers count as running (paused timers are already stopped)
	for (const rt of activeRoutineTimers) {
		if (rt.segmentStartedAt !== null) {
			activeTimers.push({
				kind: 'ROUTINE',
				targetId: rt.routineId,
				label: rt.routineName,
				focusLevel: rt.focusLevel
			});
		}
	}

	return {
		activeDateStr,
		activities: activityRows.map((a) => ({
			id: a.id,
			name: a.name,
			categoryName: a.categoryName ?? null,
			focusLevel: a.focusLevel,
			description: a.description ?? null,
			defaultSessionMinutes: a.defaultEstimatedMinutes ?? null
		})),
		routines: routineRows.map((r) => ({
			id: r.id,
			title: r.name,
			time: r.preferredTime ?? null,
			focusLevel: r.focusLevel,
			estimatedMinutes: r.estimatedMinutes
		})),
		todayPlanItems: planRows.map((p) => ({
			id: p.id,
			title: p.title,
			time: p.startTime ?? null,
			focusLevel: p.activityFocus ?? (p.itemType === 'WORK_TARGET' ? 'HIGH' : 'MEDIUM'),
			estimatedMinutes: p.plannedMinutes ?? null,
			activityId: p.activityId ?? null
		})),
		activeTimers
	};
}

function buildEntityLabelMap(context: IntentRouterContext): Map<string, string> {
	const map = new Map<string, string>();
	for (const act of context.activities) {
		map.set(`activity:${act.id}`, act.name);
	}
	for (const rtn of context.routines) {
		map.set(`routine:${rtn.id}`, rtn.title);
	}
	for (const plan of context.todayPlanItems) {
		map.set(`plan:${plan.id}`, plan.title);
	}
	return map;
}

/**
 * Application service for the System 1 -> System 2 Confidence-Gated Intent Router.
 * Pure classification + validation (no DB mutations). Always fails open to System 2
 * when the Decision Model is unconfigured or encounters an upstream error.
 */
export async function routeNaturalCommand(
	user: SessionUser,
	prompt: string,
	savedSettings?: DecryptedUserAiSettings,
	providerOverride?: DecisionProvider
): Promise<AiRouteCommandResponse> {
	let provider = providerOverride;
	if (!provider) {
		const resolved = resolveDecisionConfig(savedSettings);
		if (!resolved.apiKey) {
			return {
				outcome: 'escalate',
				reason: 'decision_unconfigured',
				latencyMs: 0
			};
		}
		provider = createResolvedDecisionProvider(resolved);
	}

	const traceId = createTraceId();
	const spanId = createSpanId();
	const startedAtMs = Date.now();
	const startedAt = performance.now();
	try {
		const context = await loadUserIntentRouterContext(user);
		const spec = buildIntentRouterQuestionSpec(prompt, context);
		const response = await provider.evaluate(spec);
		const endedAtMs = Date.now();
		const decision = evaluateIntentRouterGate({
			prompt,
			answers: response.answers,
			context,
			policy: DEFAULT_INTENT_ROUTER_POLICY
		});
		const answerTraces = buildAnswerTraces(response.answers, buildEntityLabelMap(context));

		if (decision.outcome === 'execute') {
			recordAiTrace({
				kind: 'decision.intent_router',
				traceId,
				spanId,
				startedAtMs,
				endedAtMs,
				timestamp: new Date(endedAtMs).toISOString(),
				userId: user.id,
				model: response.model,
				latencyMs: response.latencyMs,
				prompt,
				outcome: 'execute',
				confidence: decision.confidence,
				action: decision.action,
				policy: DEFAULT_INTENT_ROUTER_POLICY,
				answers: answerTraces,
				inputContext: spec.input
			});
			return {
				outcome: 'execute',
				action: decision.action,
				confidence: decision.confidence,
				latencyMs: response.latencyMs,
				traceId,
				spanId
			};
		}

		recordAiTrace({
			kind: 'decision.intent_router',
			traceId,
			spanId,
			startedAtMs,
			endedAtMs,
			timestamp: new Date(endedAtMs).toISOString(),
			userId: user.id,
			model: response.model,
			latencyMs: response.latencyMs,
			prompt,
			outcome: 'escalate',
			reason: decision.reason,
			confidence: decision.confidence,
			policy: DEFAULT_INTENT_ROUTER_POLICY,
			answers: answerTraces,
			inputContext: spec.input
		});

		return {
			outcome: 'escalate',
			reason: decision.reason,
			resolvedIntent: decision.resolvedIntent,
			confidence: decision.confidence,
			latencyMs: response.latencyMs,
			traceId,
			spanId
		};
	} catch (err) {
		const safeError = sanitizeUpstreamError(err, 'Decision model request failed');
		const endedAtMs = Date.now();
		const latencyMs = Math.round(performance.now() - startedAt);
		recordAiTrace({
			kind: 'decision.intent_router',
			traceId,
			spanId,
			startedAtMs,
			endedAtMs,
			timestamp: new Date(endedAtMs).toISOString(),
			userId: user.id,
			model: provider.model,
			latencyMs,
			prompt,
			outcome: 'escalate',
			reason: 'provider_error',
			policy: DEFAULT_INTENT_ROUTER_POLICY,
			answers: {},
			error: safeError
		});
		return {
			outcome: 'escalate',
			reason: 'provider_error',
			latencyMs,
			traceId,
			spanId
		};
	}
}
