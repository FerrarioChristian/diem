<script lang="ts">
	import ListTodo from '@lucide/svelte/icons/list-todo';
	import Flag from '@lucide/svelte/icons/flag';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { fuzzyFilter, type FuzzyKey } from '#lib/utils/fuzzy.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		backlogTodos: ActivityTodoView[];
		todayStr: string;
		tomorrowStr: string;
		activities: Array<{
			id: string;
			name: string;
			categoryColor: string;
		}>;
		onPlanTodo: (todo: ActivityTodoView) => void;
	}

	let { backlogTodos, todayStr, tomorrowStr, activities, onPlanTodo }: Props = $props();

	let search = $state('');
	let selectedActivityId = $state('all');

	let hasFilters = $derived(search.trim() !== '' || selectedActivityId !== 'all');

	function clearFilters() {
		search = '';
		selectedActivityId = 'all';
	}

	let activityOptions = $derived<ComboboxOption[]>([
		{ value: 'all', label: m.tomorrow_all_activities() },
		...activities.map((a) => ({
			value: a.id,
			label: a.name,
			dotClass: getCategoryColor(a.categoryColor).dotClass
		}))
	]);

	const BACKLOG_FUZZY_KEYS: FuzzyKey<ActivityTodoView>[] = [
		{ name: 'title', weight: 3, get: (t) => t.title },
		{ name: 'activity', weight: 1.5, get: (t) => t.activityName },
		{ name: 'category', weight: 1, get: (t) => t.categoryName }
	];

	let filteredBacklog = $derived.by(() => {
		const base =
			selectedActivityId === 'all'
				? backlogTodos
				: backlogTodos.filter((t) => t.activityId === selectedActivityId);
		return fuzzyFilter(base, search, { keys: BACKLOG_FUZZY_KEYS });
	});
</script>

<section class="space-y-2.5">
	<div class="flex items-center justify-between">
		<div class="flex items-center gap-1.5">
			<ListTodo class="size-3.5 text-blue-500" />
			<h2 class="text-sm font-semibold tracking-tight">
				{m.tomorrow_backlog_heading({ count: String(backlogTodos.length) })}
			</h2>
		</div>
		<Button href="/activities" variant="ghost" size="xs">{m.nav_activities()}</Button>
	</div>

	{#if backlogTodos.length === 0}
		<p class="py-2 text-xs text-muted-foreground">
			{m.tomorrow_backlog_empty()}
		</p>
	{:else}
		<div class="flex items-center gap-1.5">
			<Input
				bind:value={search}
				placeholder={m.tomorrow_backlog_search()}
				class="h-7 flex-1 text-xs"
				aria-label={m.tomorrow_backlog_search()}
			/>
			<Combobox
				bind:value={selectedActivityId}
				options={activityOptions}
				placeholder={m.common_all()}
				searchPlaceholder={m.tomorrow_backlog_filter_activity()}
				class="h-7 w-32 text-xs"
				ariaLabel={m.tomorrow_backlog_filter_activity()}
			/>
		</div>

		<div class="max-h-72 overflow-y-auto">
			{#if filteredBacklog.length === 0}
				<div class="flex flex-col items-center gap-2 py-6 text-center">
					<p class="text-xs text-muted-foreground">{m.tomorrow_empty_filtered_title()}</p>
					{#if hasFilters}
						<Button variant="outline" size="xs" onclick={clearFilters}>
							{m.tomorrow_clear_filters()}
						</Button>
					{/if}
				</div>
			{:else}
				{#each filteredBacklog as todo (todo.id)}
					{@const focus = getFocusMeta(todo.focusLevel)}
					{@const isDueOverdue = Boolean(todo.dueDate && todo.dueDate < todayStr)}
					{@const isDueSoon = Boolean(
						todo.dueDate && todo.dueDate >= todayStr && todo.dueDate <= tomorrowStr
					)}
					{@const checklistDone = todo.checklistItems.filter((c) => c.completed).length}
					<div class="flex items-center justify-between gap-2 py-2">
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-1.5">
								<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
								{#if todo.priority === 'HIGH'}
									<Flag
										class="size-3 shrink-0 text-amber-500"
										aria-label={m.todos_priority_high()}
									/>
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
											: isDueSoon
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
								{#if todo.checklistItems.length > 0}
									<span aria-hidden="true">·</span>
									<span class="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
										<ListChecks class="size-3 opacity-75" />
										{checklistDone}/{todo.checklistItems.length}
									</span>
								{/if}
							</div>
						</div>

						<Button variant="outline" size="xs" onclick={() => onPlanTodo(todo)}>
							<Plus class="size-3" />
							{m.tomorrow_plan_btn()}
						</Button>
					</div>
				{/each}
			{/if}
		</div>
	{/if}
</section>
