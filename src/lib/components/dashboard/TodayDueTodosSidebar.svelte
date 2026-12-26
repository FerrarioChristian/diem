<script lang="ts">
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Flag from '@lucide/svelte/icons/flag';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		todos: ActivityTodoView[];
		todayStr: string;
		onPlanToday: (todo: ActivityTodoView) => void;
	}

	let { todos, todayStr, onPlanToday }: Props = $props();
</script>

{#if todos.length > 0}
	<section class="space-y-2.5">
		<div class="flex items-center gap-1.5">
			<CalendarClock class="size-3.5 text-amber-500" />
			<h2 class="text-sm font-semibold tracking-tight">
				{m.today_due_unplanned_heading({ count: String(todos.length) })}
			</h2>
		</div>
		<p class="text-xs text-muted-foreground">
			{m.today_due_unplanned_desc()}
		</p>

		<div class="divide-y divide-border/50 border-t">
			{#each todos as todo (todo.id)}
				{@const focus = getFocusMeta(todo.focusLevel)}
				{@const isDueOverdue = Boolean(todo.dueDate && todo.dueDate < todayStr)}
				{@const isDueToday = todo.dueDate === todayStr}
				<div class="flex items-center justify-between gap-2 py-2">
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<span class="size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
							></span>
							{#if todo.priority === 'HIGH'}
								<Flag class="size-3 shrink-0 text-amber-500" aria-label={m.todos_priority_high()} />
							{/if}
							<a
								href="/activities/{todo.activityId}/todos/{todo.id}"
								class="truncate text-sm font-medium hover:underline"
							>
								{todo.title}
							</a>
						</div>
						<div
							class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
						>
							<span class="truncate">{todo.activityName}</span>
							{#if todo.dueDate}
								<span aria-hidden="true">·</span>
								<span
									class="shrink-0 tabular-nums {isDueOverdue
										? 'font-medium text-destructive'
										: isDueToday
											? 'font-medium text-amber-600 dark:text-amber-400'
											: ''}"
								>
									{m.todos_due_short({ date: todo.dueDate })}
								</span>
							{/if}
							{#if todo.estimatedMinutes}
								<span aria-hidden="true">·</span>
								<span class="shrink-0 tabular-nums">~{todo.estimatedMinutes}m</span>
							{/if}
						</div>
					</div>

					<Button variant="outline" size="xs" class="shrink-0" onclick={() => onPlanToday(todo)}>
						<Plus class="size-3" />
						{m.today_plan_today_btn()}
					</Button>
				</div>
			{/each}
		</div>
	</section>
{/if}
