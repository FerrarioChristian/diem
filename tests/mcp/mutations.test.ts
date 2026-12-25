import { describe, expect, it } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import {
	activitySessions,
	activityTodos,
	dailyPlanItems,
	routines,
	sleepLogs
} from '#lib/server/db/schema.js';
import { listActivitiesWithSummary } from '#lib/server/services/activity.service.js';
import { resolveActiveDay } from '#lib/server/domain/day-cycle.js';
import { addDays, toLocalDateString } from '#lib/utils/date.js';
import { rpcCall, withMcpTestClient } from './helpers.js';

describe('TimeTrack MCP mutation tools', () => {
	it('hides timer and plan tools from read-only tokens and rejects direct calls', async () => {
		await withMcpTestClient(['read'], async ({ clientTransport }) => {
			const listRes = await rpcCall(clientTransport, 1, 'tools/list');
			const toolNames = (listRes.result as { tools: Array<{ name: string }> }).tools.map(
				(t) => t.name
			);
			expect(toolNames).toEqual([
				'search_items',
				'get_today_agenda',
				'get_activities',
				'get_tomorrow_plan',
				'get_backlog',
				'get_active_timers'
			]);

			const timerRes = await rpcCall(clientTransport, 2, 'tools/call', {
				name: 'start_timer',
				arguments: { kind: 'ACTIVITY', targetId: '00000000-0000-0000-0000-000000000000' }
			});
			expect(timerRes.error).toBeDefined();

			const planRes = await rpcCall(clientTransport, 3, 'tools/call', {
				name: 'plan_item',
				arguments: { itemType: 'EVENT', title: 'Should fail' }
			});
			expect(planRes.error).toBeDefined();
		});
	});

	it('plans and reschedules a tomorrow item, and starts/stops a timer for @demo', async () => {
		await withMcpTestClient(['read', 'timer', 'plan'], async ({ clientTransport, demoUser }) => {
			let createdPlanId: string | null = null;
			let createdSessionId: string | null = null;
			let createdPlanSessionId: string | null = null;
			let createdTodoId: string | null = null;
			let createdTodoSessionId: string | null = null;
			let createdManualSessionId: string | null = null;

			try {
				// 0. Reject WORK_TARGET with a nonexistent / placeholder activityId
				const fakeActRes = await rpcCall(clientTransport, 10, 'tools/call', {
					name: 'plan_item',
					arguments: {
						itemType: 'WORK_TARGET',
						activityId: '00000000-0000-0000-0000-000000000000',
						plannedMinutes: 45
					}
				});
				const fakeActResult = fakeActRes.result as {
					isError?: boolean;
					content: Array<{ text: string }>;
				};
				expect(fakeActResult.isError).toBe(true);
				expect(fakeActResult.content[0]?.text).toContain('not found');

				// 1. Plan an EVENT for tomorrow, reschedule it, then start/stop a PLAN_ITEM timer on it
				const planRes = await rpcCall(clientTransport, 1, 'tools/call', {
					name: 'plan_item',
					arguments: {
						itemType: 'EVENT',
						title: 'MCP Test Event',
						startTime: '15:00',
						plannedMinutes: 30
					}
				});
				const planResult = planRes.result as {
					isError?: boolean;
					structuredContent: { id: string; date: string; itemType: string };
				};
				expect(planResult.isError).toBeUndefined();
				createdPlanId = planResult.structuredContent.id;
				expect(planResult.structuredContent.itemType).toBe('EVENT');

				const reschedRes = await rpcCall(clientTransport, 2, 'tools/call', {
					name: 'reschedule_item',
					arguments: {
						kind: 'PLAN_ITEM',
						id: createdPlanId,
						startTime: '16:30'
					}
				});
				const reschedResult = reschedRes.result as {
					isError?: boolean;
					structuredContent: {
						previousTime?: string;
						newTime?: string;
					};
				};
				expect(reschedResult.isError).toBeUndefined();
				expect(reschedResult.structuredContent.previousTime).toBe('15:00');
				expect(reschedResult.structuredContent.newTime).toBe('16:30');

				const startPlanRes = await rpcCall(clientTransport, 3, 'tools/call', {
					name: 'start_timer',
					arguments: { kind: 'PLAN_ITEM', targetId: createdPlanId }
				});
				const startPlanResult = startPlanRes.result as {
					isError?: boolean;
					structuredContent: { sessionId?: string };
				};
				expect(startPlanResult.isError).toBeUndefined();
				createdPlanSessionId = startPlanResult.structuredContent.sessionId ?? null;

				const stopPlanRes = await rpcCall(clientTransport, 4, 'tools/call', {
					name: 'stop_timer',
					arguments: { kind: 'PLAN_ITEM', targetId: createdPlanId }
				});
				const stopPlanResult = stopPlanRes.result as {
					isError?: boolean;
					structuredContent: { sessionId?: string };
				};
				expect(stopPlanResult.isError).toBeUndefined();
				expect(stopPlanResult.structuredContent.sessionId).toBe(createdPlanSessionId ?? undefined);

				const completePlanRes = await rpcCall(clientTransport, 12, 'tools/call', {
					name: 'complete_item',
					arguments: { kind: 'PLAN_ITEM', id: createdPlanId }
				});
				const completePlanResult = completePlanRes.result as {
					isError?: boolean;
					structuredContent: { alreadyCompleted?: boolean };
				};
				expect(completePlanResult.isError).toBeUndefined();
				expect(completePlanResult.structuredContent.alreadyCompleted).toBe(false);

				// 2. Start & stop timer on an inactive @demo activity, plus TODO lifecycle + manual session
				const activities = await listActivitiesWithSummary(demoUser.id, demoUser.timezone);
				const inactive = activities.find(
					(a) => a.activeSessionStartAt === null && a.archivedAt === null
				);
				if (inactive) {
					const startRes = await rpcCall(clientTransport, 5, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'ACTIVITY', targetId: inactive.id }
					});
					const startResult = startRes.result as {
						isError?: boolean;
						structuredContent: { sessionId?: string; targetId: string };
					};
					expect(startResult.isError).toBeUndefined();
					createdSessionId = startResult.structuredContent.sessionId ?? null;

					const agendaWhileActive = await rpcCall(clientTransport, 11, 'tools/call', {
						name: 'get_today_agenda',
						arguments: {}
					});
					const agendaText = (agendaWhileActive.result as { content: Array<{ text: string }> })
						.content[0]?.text;
					expect(agendaText).toContain(`kind: ACTIVITY, targetId: ${inactive.id}`);

					const stopRes = await rpcCall(clientTransport, 6, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'ACTIVITY', targetId: inactive.id, notes: 'MCP test session' }
					});
					const stopResult = stopRes.result as {
						isError?: boolean;
						structuredContent: { sessionId?: string };
					};
					expect(stopResult.isError).toBeUndefined();
					expect(stopResult.structuredContent.sessionId).toBe(createdSessionId ?? undefined);

					// Create TODO -> start_timer(kind: TODO) -> stop_timer(kind: TODO) -> complete_item(kind: TODO)
					const todoRes = await rpcCall(clientTransport, 13, 'tools/call', {
						name: 'create_todo',
						arguments: {
							activityId: inactive.id,
							title: 'MCP Test Todo',
							estimatedMinutes: 20
						}
					});
					const todoResult = todoRes.result as {
						isError?: boolean;
						structuredContent: { id: string };
					};
					expect(todoResult.isError).toBeUndefined();
					createdTodoId = todoResult.structuredContent.id;

					const startTodoRes = await rpcCall(clientTransport, 14, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'TODO', targetId: createdTodoId }
					});
					const startTodoResult = startTodoRes.result as {
						isError?: boolean;
						structuredContent: { sessionId?: string; todoId?: string };
					};
					expect(startTodoResult.isError).toBeUndefined();
					createdTodoSessionId = startTodoResult.structuredContent.sessionId ?? null;
					expect(startTodoResult.structuredContent.todoId).toBe(createdTodoId);

					const stopTodoRes = await rpcCall(clientTransport, 15, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'TODO', targetId: createdTodoId }
					});
					expect((stopTodoRes.result as { isError?: boolean }).isError).toBeUndefined();

					const completeTodoRes = await rpcCall(clientTransport, 16, 'tools/call', {
						name: 'complete_item',
						arguments: { kind: 'TODO', id: createdTodoId }
					});
					expect((completeTodoRes.result as { isError?: boolean }).isError).toBeUndefined();

					// Log manual session (use yesterday so 09:00 is never in the future before 09:25 local time)
					const yesterdayDate = addDays(toLocalDateString(new Date(), demoUser.timezone), -1);
					const manualRes = await rpcCall(clientTransport, 17, 'tools/call', {
						name: 'log_manual_session',
						arguments: {
							activityId: inactive.id,
							date: yesterdayDate,
							startTime: '09:00',
							durationMinutes: 25,
							notes: 'MCP manual test'
						}
					});
					const manualResult = manualRes.result as {
						isError?: boolean;
						structuredContent: { sessionId: string };
					};
					expect(manualResult.isError).toBeUndefined();
					createdManualSessionId = manualResult.structuredContent.sessionId;
				}

				// 3. Start -> pause -> discard a ROUTINE timer on @demo (non-destructive)
				const [demoRoutine] = await db
					.select({ id: routines.id })
					.from(routines)
					.where(eq(routines.userId, demoUser.id))
					.limit(1);
				if (demoRoutine) {
					const startRt = await rpcCall(clientTransport, 7, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, mode: 'stopwatch' }
					});
					expect((startRt.result as { isError?: boolean }).isError).toBeUndefined();

					const pauseRt = await rpcCall(clientTransport, 8, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, routineAction: 'pause' }
					});
					expect((pauseRt.result as { isError?: boolean }).isError).toBeUndefined();

					const discardRt = await rpcCall(clientTransport, 9, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, routineAction: 'discard' }
					});
					expect((discardRt.result as { isError?: boolean }).isError).toBeUndefined();
				}
			} finally {
				for (const sid of [
					createdPlanSessionId,
					createdSessionId,
					createdTodoSessionId,
					createdManualSessionId
				]) {
					if (sid) {
						await db
							.delete(activitySessions)
							.where(and(eq(activitySessions.id, sid), eq(activitySessions.userId, demoUser.id)));
					}
				}
				if (createdTodoId) {
					await db
						.delete(activityTodos)
						.where(and(eq(activityTodos.id, createdTodoId), eq(activityTodos.userId, demoUser.id)));
				}
				if (createdPlanId) {
					await db
						.delete(dailyPlanItems)
						.where(
							and(eq(dailyPlanItems.id, createdPlanId), eq(dailyPlanItems.userId, demoUser.id))
						);
				}
			}
		});
	});

	it('enforces date windows, supports TODO unschedule, reconciles active timers on complete_item, and preserves sleep fields on partial updates', async () => {
		await withMcpTestClient(['read', 'timer', 'plan'], async ({ clientTransport, demoUser }) => {
			const { activeDateStr } = resolveActiveDay(
				new Date(),
				demoUser.timezone,
				demoUser.wakeTime,
				demoUser.bedTime
			);
			const sleepTestDate = addDays(activeDateStr, -6);
			const [previousSleep] = await db
				.select()
				.from(sleepLogs)
				.where(and(eq(sleepLogs.userId, demoUser.id), eq(sleepLogs.date, sleepTestDate)))
				.limit(1);

			let createdTodoId: string | null = null;
			let createdPlanId: string | null = null;
			let createdPlanSessionId: string | null = null;

			try {
				// 1. Out-of-window dates rejected on reschedule_item, create_todo, log_sleep
				const badSleepRes = await rpcCall(clientTransport, 100, 'tools/call', {
					name: 'log_sleep',
					arguments: { date: '2020-01-01', durationMinutes: 420 }
				});
				expect((badSleepRes.result as { isError?: boolean }).isError).toBe(true);

				// 2. Partial log_sleep preserves existing wakeAt/bedAt & notes
				const sleepInitRes = await rpcCall(clientTransport, 101, 'tools/call', {
					name: 'log_sleep',
					arguments: {
						date: sleepTestDate,
						durationMinutes: 450,
						wakeTime: '07:30',
						quality: 4,
						notes: 'Initial note'
					}
				});
				expect((sleepInitRes.result as { isError?: boolean }).isError).toBeUndefined();

				const sleepPartialRes = await rpcCall(clientTransport, 102, 'tools/call', {
					name: 'log_sleep',
					arguments: {
						date: sleepTestDate,
						durationMinutes: 460,
						quality: 5
					}
				});
				expect((sleepPartialRes.result as { isError?: boolean }).isError).toBeUndefined();

				const [afterPartial] = await db
					.select()
					.from(sleepLogs)
					.where(and(eq(sleepLogs.userId, demoUser.id), eq(sleepLogs.date, sleepTestDate)))
					.limit(1);
				expect(afterPartial?.durationMinutes).toBe(460);
				expect(afterPartial?.quality).toBe(5);
				expect(afterPartial?.wakeAt).not.toBeNull();
				expect(afterPartial?.bedAt).not.toBeNull();
				expect(afterPartial?.notes).toBe('Initial note');

				// 3. TODO unschedule (date: null) + reschedule date-window guard + ignoredParams echo
				const activities = await listActivitiesWithSummary(demoUser.id, demoUser.timezone);
				const inactive = activities.find(
					(a) => a.activeSessionStartAt === null && a.archivedAt === null
				);
				if (inactive) {
					const badTodoRes = await rpcCall(clientTransport, 103, 'tools/call', {
						name: 'create_todo',
						arguments: {
							activityId: inactive.id,
							title: 'Far Future Todo',
							plannedDate: '2099-01-01'
						}
					});
					expect((badTodoRes.result as { isError?: boolean }).isError).toBe(true);

					const todoRes = await rpcCall(clientTransport, 104, 'tools/call', {
						name: 'create_todo',
						arguments: {
							activityId: inactive.id,
							title: 'MCP Unschedule Test Todo',
							plannedDate: addDays(activeDateStr, 1)
						}
					});
					createdTodoId = (todoRes.result as { structuredContent: { id: string } })
						.structuredContent.id;

					const badResched = await rpcCall(clientTransport, 105, 'tools/call', {
						name: 'reschedule_item',
						arguments: { kind: 'TODO', id: createdTodoId, date: '1999-01-01' }
					});
					expect((badResched.result as { isError?: boolean }).isError).toBe(true);

					const unschedRes = await rpcCall(clientTransport, 106, 'tools/call', {
						name: 'reschedule_item',
						arguments: { kind: 'TODO', id: createdTodoId, date: null, plannedMinutes: 45 }
					});
					const unschedPayload = unschedRes.result as {
						isError?: boolean;
						structuredContent: { newDate?: string | null; ignoredParams?: string[] };
					};
					expect(unschedPayload.isError).toBeUndefined();
					expect(unschedPayload.structuredContent.newDate).toBeNull();
					expect(unschedPayload.structuredContent.ignoredParams).toEqual(['plannedMinutes']);

					// 4. Reject start_timer(ACTIVITY, todoId) when todoId does not belong to activity
					const otherActivity = activities.find(
						(a) => a.id !== inactive.id && a.archivedAt === null
					);
					if (otherActivity) {
						const mismatchRes = await rpcCall(clientTransport, 107, 'tools/call', {
							name: 'start_timer',
							arguments: { kind: 'ACTIVITY', targetId: otherActivity.id, todoId: createdTodoId }
						});
						expect((mismatchRes.result as { isError?: boolean }).isError).toBe(true);
					}
				}

				// 5. complete_item on PLAN_ITEM with active timer reconciles & stops the timer
				const planRes = await rpcCall(clientTransport, 108, 'tools/call', {
					name: 'plan_item',
					arguments: { itemType: 'EVENT', title: 'MCP Reconcile Event', plannedMinutes: 30 }
				});
				createdPlanId = (planRes.result as { structuredContent: { id: string } }).structuredContent
					.id;

				const startPlanRes = await rpcCall(clientTransport, 109, 'tools/call', {
					name: 'start_timer',
					arguments: { kind: 'PLAN_ITEM', targetId: createdPlanId, mode: 'countdown' }
				});
				const startPlanPayload = startPlanRes.result as {
					isError?: boolean;
					structuredContent: { sessionId?: string; ignoredParams?: string[] };
				};
				expect(startPlanPayload.isError).toBeUndefined();
				expect(startPlanPayload.structuredContent.ignoredParams).toEqual(['mode']);
				createdPlanSessionId = startPlanPayload.structuredContent.sessionId ?? null;

				const completePlanRes = await rpcCall(clientTransport, 110, 'tools/call', {
					name: 'complete_item',
					arguments: { kind: 'PLAN_ITEM', id: createdPlanId }
				});
				const completePlanPayload = completePlanRes.result as {
					isError?: boolean;
					structuredContent: { alreadyCompleted?: boolean; activeTimerStopped?: boolean };
				};
				expect(completePlanPayload.isError).toBeUndefined();
				expect(completePlanPayload.structuredContent.activeTimerStopped).toBe(true);

				// 6. Routine start_timer reports alreadyRunning and resumed accurately
				const [demoRoutine] = await db
					.select({ id: routines.id })
					.from(routines)
					.where(eq(routines.userId, demoUser.id))
					.limit(1);
				if (demoRoutine) {
					const r1 = await rpcCall(clientTransport, 111, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, pomodoroMinutes: 10 }
					});
					const r1Payload = r1.result as {
						structuredContent: { ignoredParams?: string[]; alreadyRunning?: boolean };
					};
					expect(r1Payload.structuredContent.ignoredParams).toEqual(['pomodoroMinutes']);
					expect(r1Payload.structuredContent.alreadyRunning).toBeUndefined();

					const r2 = await rpcCall(clientTransport, 112, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id }
					});
					expect(
						(r2.result as { structuredContent: { alreadyRunning?: boolean } }).structuredContent
							.alreadyRunning
					).toBe(true);

					await rpcCall(clientTransport, 113, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, routineAction: 'pause' }
					});

					const r3 = await rpcCall(clientTransport, 114, 'tools/call', {
						name: 'start_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id }
					});
					expect(
						(r3.result as { structuredContent: { resumed?: boolean } }).structuredContent.resumed
					).toBe(true);

					await rpcCall(clientTransport, 115, 'tools/call', {
						name: 'stop_timer',
						arguments: { kind: 'ROUTINE', targetId: demoRoutine.id, routineAction: 'discard' }
					});
				}
			} finally {
				if (createdPlanSessionId) {
					await db
						.delete(activitySessions)
						.where(
							and(
								eq(activitySessions.id, createdPlanSessionId),
								eq(activitySessions.userId, demoUser.id)
							)
						);
				}
				if (createdTodoId) {
					await db
						.delete(activityTodos)
						.where(and(eq(activityTodos.id, createdTodoId), eq(activityTodos.userId, demoUser.id)));
				}
				if (createdPlanId) {
					await db
						.delete(dailyPlanItems)
						.where(
							and(eq(dailyPlanItems.id, createdPlanId), eq(dailyPlanItems.userId, demoUser.id))
						);
				}
				if (previousSleep) {
					await db
						.update(sleepLogs)
						.set({
							bedAt: previousSleep.bedAt,
							wakeAt: previousSleep.wakeAt,
							durationMinutes: previousSleep.durationMinutes,
							quality: previousSleep.quality,
							notes: previousSleep.notes
						})
						.where(eq(sleepLogs.id, previousSleep.id));
				} else {
					await db
						.delete(sleepLogs)
						.where(and(eq(sleepLogs.userId, demoUser.id), eq(sleepLogs.date, sleepTestDate)));
				}
			}
		});
	});
});
