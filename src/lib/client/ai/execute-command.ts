import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import type { IntentRouterAction } from '#lib/domain/ai/intent-router.js';
import * as m from '#lib/paraglide/messages.js';
import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
import { postJson } from '#lib/client/toast.js';

export interface ExecuteRoutedCommandParams {
	action: IntentRouterAction;
	latencyMs: number;
	originalPrompt: string;
	onEscalateToSystem2: (prompt: string) => void;
}

/**
 * Executes a validated System 1 Intent Router action using TimeTrack's native client flows.
 * Reuses `timerFlow` for Focus Matrix conflict detection and the native Wrap-Up dialog,
 * requiring zero MCP server or PAT setup.
 */
export async function executeRoutedCommand(params: ExecuteRoutedCommandParams): Promise<void> {
	const { action, latencyMs, originalPrompt, onEscalateToSystem2 } = params;

	const feedback = {
		description: m.ai_router_system1_meta({ ms: String(latencyMs) }),
		action: {
			label: m.ai_router_ask_system2(),
			onClick: () => onEscalateToSystem2(originalPrompt)
		}
	};

	if (action.type === 'start_timer') {
		const { target } = action;

		if (target.kind === 'ACTIVITY') {
			await timerFlow.requestStart({
				activityId: target.id,
				activityName: target.label,
				focusLevel: target.focusLevel,
				preselectedTodoId: null,
				pomodoroMinutes: action.pomodoroMinutes ?? null,
				toastFeedback: feedback
			});
			return;
		}

		if (target.kind === 'PLAN_ITEM') {
			await timerFlow.requestStartPlanItem({
				planItemId: target.id,
				activityId: target.activityId ?? null,
				title: target.label,
				focusLevel: target.focusLevel,
				pomodoroMinutes: action.pomodoroMinutes ?? null,
				toastFeedback: feedback
			});
			return;
		}

		await timerFlow.requestStartRoutine({
			routineId: target.id,
			routineName: target.label,
			focusLevel: target.focusLevel,
			onProceed: async () => {
				const ok = await postJson(`/api/routine-timers/${target.id}`, {
					action: 'start',
					mode: action.routineMode ?? 'stopwatch'
				});
				if (ok) {
					toast.success(m.ai_router_routine_started({ name: target.label }), feedback);
					await invalidateAll();
				} else {
					toast.error(m.ai_router_routine_error());
				}
			}
		});
		return;
	}

	// action.type === 'stop_timer'
	const { target } = action;
	if (target.kind === 'ACTIVITY') {
		timerFlow.requestStopByActivityId(target.id, target.label);
		return;
	}

	if (target.kind === 'PLAN_ITEM') {
		timerFlow.requestStopByPlanItemId(target.id, target.label);
		return;
	}

	const ok = await postJson(`/api/routine-timers/${target.id}`, { action: 'pause' });
	if (ok) {
		toast.success(m.ai_router_routine_paused({ name: target.label }), feedback);
		await invalidateAll();
	} else {
		toast.error(m.ai_router_routine_error());
	}
}
