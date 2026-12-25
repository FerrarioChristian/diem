<script lang="ts">
	import { enhance } from '$app/forms';
	import Play from '@lucide/svelte/icons/play';
	import Layers from '@lucide/svelte/icons/layers';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import type { RoutineSessionSummary, RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		groups: RoutineSessionSummary[];
		standaloneUpcomingSoonRoutines: RoutineView[];
		selectedGroupFilterId: string | null;
		onSelectGroupFilter: (groupId: string | null) => void;
		onRunGroup: (groupId: string) => void;
	}

	let {
		groups,
		standaloneUpcomingSoonRoutines,
		selectedGroupFilterId,
		onSelectGroupFilter,
		onRunGroup
	}: Props = $props();

	let expandedGroupIds = $state<Record<string, boolean>>({});
</script>

{#snippet pullToTodayButton(routineId: string, routineName: string)}
	<form
		method="POST"
		action="?/pullToToday"
		use:enhance={() => {
			return async ({ result, update }) => {
				if (result.type === 'success') {
					toastWithUndo(
						m.routines_pulled_today_toast({ name: routineName }),
						() => postJson(`/api/routines/${routineId}/clear-schedule`),
						{
							undoSuccessMessage: m.routines_restored_schedule_toast({
								name: routineName
							})
						}
					);
				}
				await update();
			};
		}}
	>
		<input type="hidden" name="id" value={routineId} />
		<Button type="submit" variant="outline" size="xs">
			<CalendarPlus class="size-3" />
			{m.tomorrow_pull_btn()}
		</Button>
	</form>
{/snippet}

<section class="space-y-2.5">
	<div class="flex items-center justify-between">
		<div class="flex items-center gap-1.5">
			<Layers class="size-3.5 text-indigo-500" />
			<h2 class="text-sm font-semibold tracking-tight">{m.today_routine_groups_heading()}</h2>
		</div>
		<Button href="/routines" variant="ghost" size="xs">{m.today_manage_btn()}</Button>
	</div>

	{#if groups.length === 0}
		<p class="py-2 text-xs text-muted-foreground">{m.today_routine_groups_empty()}</p>
	{:else}
		<div class="space-y-2">
			{#each groups as grp (grp.groupId)}
				{@const isFiltered = selectedGroupFilterId === grp.groupId}
				{@const isExpanded = Boolean(expandedGroupIds[grp.groupId])}
				<div
					class="rounded-xl border px-3 py-2.5 transition-colors {isFiltered
						? 'border-indigo-500/50 bg-indigo-500/5'
						: 'bg-card'}"
				>
					<div class="flex items-center justify-between gap-2">
						<div class="min-w-0 flex-1">
							<button
								type="button"
								onclick={() => onSelectGroupFilter(isFiltered ? null : grp.groupId)}
								class="block w-full text-left"
								title={m.today_group_filter_tooltip()}
							>
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="truncate text-sm font-medium">{grp.sessionGroup}</span>
									{#if grp.categoryName}
										<span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
											<CategoryIcon icon={grp.categoryIcon} class="size-3 opacity-80" />
											{grp.categoryName}
										</span>
									{/if}
									{#if grp.preferredTime}
										<Badge variant="outline" class="h-4.5 px-1.5 text-xs font-normal tabular-nums">
											{grp.preferredTime}
										</Badge>
									{/if}
								</div>
							</button>
							<div class="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
								{#if grp.dueTasks > 0}
									<span class="font-medium text-foreground">
										{m.today_due_count({ count: String(grp.dueTasks) })}
									</span>
									<span class="tabular-nums">~{grp.totalEstimatedMinutesDue}m</span>
								{:else}
									<span>{m.today_zero_due()}</span>
								{/if}
								{#if grp.upcomingSoonRoutines.length > 0}
									<button
										type="button"
										onclick={() =>
											(expandedGroupIds = {
												...expandedGroupIds,
												[grp.groupId]: !isExpanded
											})}
										aria-expanded={isExpanded}
										aria-label={m.today_toggle_upcoming_aria()}
										class="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground"
									>
										<span>
											{m.today_soon_count({
												count: String(grp.upcomingSoonRoutines.length)
											})}
										</span>
										<ChevronDown
											class="size-3 transition-transform {isExpanded ? 'rotate-180' : ''}"
										/>
									</button>
								{/if}
							</div>
						</div>

						{#if grp.dueTasks > 0}
							<Button
								size="sm"
								class="shrink-0 bg-emerald-600 text-white hover:bg-emerald-700"
								onclick={() => onRunGroup(grp.groupId)}
							>
								<Play class="size-3 fill-current" />
								{m.today_run_group_btn()}
							</Button>
						{/if}
					</div>

					{#if isExpanded && grp.upcomingSoonRoutines.length > 0}
						<div class="mt-2 space-y-1.5 border-t pt-2">
							<p class="text-xs font-medium text-muted-foreground">
								{m.today_upcoming_pull_hint()}
							</p>
							{#each grp.upcomingSoonRoutines as up (up.id)}
								<div class="flex items-center justify-between gap-2 text-xs">
									<span class="truncate text-muted-foreground">
										{up.name}
										<span class="opacity-70">
											({up.daysUntilDue === 1
												? m.today_due_tomorrow()
												: m.today_due_in_days({ days: String(up.daysUntilDue) })})
										</span>
									</span>
									{@render pullToTodayButton(up.id, up.name)}
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

{#if standaloneUpcomingSoonRoutines.length > 0}
	<section class="space-y-2 pt-4">
		<h3 class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
			{m.today_upcoming_standalone_heading()}
		</h3>
		<div class="space-y-1.5">
			{#each standaloneUpcomingSoonRoutines as up (up.id)}
				<div class="flex items-center justify-between gap-2 text-xs">
					<a href="/routines/{up.id}" class="truncate font-medium hover:underline">
						{up.name}
						<span class="font-normal text-muted-foreground">
							· {up.daysUntilDue === 1
								? m.today_due_tomorrow()
								: m.today_due_in_days({ days: String(up.daysUntilDue) })}
						</span>
					</a>
					{@render pullToTodayButton(up.id, up.name)}
				</div>
			{/each}
		</div>
	</section>
{/if}
