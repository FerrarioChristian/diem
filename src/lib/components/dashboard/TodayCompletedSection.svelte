<script lang="ts">
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { RoutineView } from '#lib/server/services/routine.service.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import type { TodayPlanItemView } from '#lib/server/services/today.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		completedRoutines: RoutineView[];
		completedTodos: ActivityTodoView[];
		completedPlanItems?: TodayPlanItemView[];
		onUndoRoutine: (routineId: string, routineName: string) => void;
		onReopenTodo: (todoId: string, todoTitle: string) => void;
		onReopenPlanItem?: (planItemId: string, title: string) => void;
	}

	let {
		completedRoutines,
		completedTodos,
		completedPlanItems = [],
		onUndoRoutine,
		onReopenTodo,
		onReopenPlanItem
	}: Props = $props();

	let open = $state(false);
	const totalCount = $derived(
		completedRoutines.length + completedTodos.length + completedPlanItems.length
	);
</script>

{#if totalCount > 0}
	<section class="pt-2">
		<Collapsible.Root bind:open>
			<Collapsible.Trigger
				class="flex w-full items-center justify-between py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
			>
				<span class="inline-flex items-center gap-2">
					<CheckCircle2 class="size-3.5 text-emerald-500" />
					{m.today_completed_heading({ count: String(totalCount) })}
				</span>
				<ChevronDown class="size-3.5 transition-transform {open ? 'rotate-180' : ''}" />
			</Collapsible.Trigger>
			<Collapsible.Content class="mt-2 divide-y border-t">
				{#each completedRoutines as r (r.id)}
					<div class="flex items-center justify-between gap-2 py-2 text-sm">
						<a
							href="/routines/{r.id}"
							class="truncate text-muted-foreground line-through hover:text-foreground"
						>
							{r.name}
						</a>
						<Button variant="ghost" size="xs" onclick={() => onUndoRoutine(r.id, r.name)}>
							<Undo2 class="size-3.5" />
							{m.today_undo_btn()}
						</Button>
					</div>
				{/each}
				{#each completedTodos as t (t.id)}
					<div class="flex items-center justify-between gap-2 py-2 text-sm">
						<a
							href="/activities/{t.activityId}/todos/{t.id}"
							class="truncate text-muted-foreground line-through hover:text-foreground"
						>
							{t.title}
							<span class="text-xs opacity-70">· {t.activityName}</span>
						</a>
						<Button variant="ghost" size="xs" onclick={() => onReopenTodo(t.id, t.title)}>
							<Undo2 class="size-3.5" />
							{m.today_undo_btn()}
						</Button>
					</div>
				{/each}
				{#each completedPlanItems as p (p.id)}
					{@const label = p.itemType === 'WORK_TARGET' && p.activityName ? p.activityName : p.title}
					<div class="flex items-center justify-between gap-2 py-2 text-sm">
						{#if p.activityId}
							<a
								href="/activities/{p.activityId}"
								class="truncate text-muted-foreground line-through hover:text-foreground"
							>
								{label}
							</a>
						{:else}
							<span class="truncate text-muted-foreground line-through">{label}</span>
						{/if}
						{#if onReopenPlanItem}
							<Button variant="ghost" size="xs" onclick={() => onReopenPlanItem(p.id, label)}>
								<Undo2 class="size-3.5" />
								{m.today_undo_btn()}
							</Button>
						{/if}
					</div>
				{/each}
			</Collapsible.Content>
		</Collapsible.Root>
	</section>
{/if}
