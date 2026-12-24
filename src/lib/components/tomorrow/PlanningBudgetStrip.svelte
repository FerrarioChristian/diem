<script lang="ts">
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { FOCUS_LEVELS, FOCUS_LEVEL_META } from '#lib/utils/focus.js';
	import type {
		PlannedDayBudgetResult,
		PlannerCapacityStatus
	} from '#lib/domain/planner.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		formattedDate: string;
		budget: PlannedDayBudgetResult;
		wakeTime: string;
		bedTime: string;
		overlapCount: number;
		onOpenSchedule: () => void;
	}

	let { formattedDate, budget, wakeTime, bedTime, overlapCount, onOpenSchedule }: Props = $props();

	const STATUS_META: Record<PlannerCapacityStatus, { label: () => string; className: string }> = {
		LIGHT: {
			label: () => m.tomorrow_status_light(),
			className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
		},
		BALANCED: {
			label: () => m.tomorrow_status_balanced(),
			className: 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
		},
		HEAVY: {
			label: () => m.tomorrow_status_heavy(),
			className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
		},
		OVERBOOKED: {
			label: () => m.tomorrow_status_overbooked(),
			className: 'border-destructive/40 bg-destructive/10 text-destructive'
		}
	};

	let status = $derived(STATUS_META[budget.status]);
	let barDenom = $derived(Math.max(1, budget.wakingCapacityMinutes, budget.totalPlannedMinutes));
	let workPct = $derived((budget.workMinutes / barDenom) * 100);
	let routinePct = $derived((budget.routineMinutes / barDenom) * 100);
	let eventPct = $derived((budget.eventMinutes / barDenom) * 100);
	let freePct = $derived(Math.max(0, 100 - workPct - routinePct - eventPct));
</script>

<section class="space-y-3 pb-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
			<h1 class="text-xl font-semibold tracking-tight">
				{m.tomorrow_title_prefix({ date: formattedDate })}
			</h1>
			<Badge variant="outline" class="h-5 px-2 text-xs font-medium {status.className}">
				{status.label()}
			</Badge>
			{#if overlapCount > 0}
				<Badge
					variant="outline"
					class="h-5 border-amber-500/40 bg-amber-500/10 px-2 text-xs font-medium text-amber-700 dark:text-amber-300"
				>
					{overlapCount === 1
						? m.tomorrow_time_overlap_one()
						: m.tomorrow_time_overlap_many({ count: String(overlapCount) })}
				</Badge>
			{/if}
			<span class="text-xs text-muted-foreground tabular-nums">
				{m.tomorrow_awake_window({
					wake: wakeTime,
					bed: bedTime,
					duration: formatDuration(budget.wakingCapacityMinutes * 60)
				})}
			</span>
		</div>

		<Button variant="ghost" size="xs" onclick={onOpenSchedule}>
			<SlidersHorizontal class="size-3.5" />
			{m.budget_schedule_btn()}
		</Button>
	</div>

	<div class="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-4">
		<div>
			<p class="text-xs text-muted-foreground">{m.tomorrow_total_planned()}</p>
			<div class="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
				<span class="text-base font-semibold">
					{formatDuration(budget.totalPlannedMinutes * 60)}
				</span>
				<span class="text-xs text-muted-foreground">
					{m.tomorrow_percent_of_day({ percent: String(budget.utilizationPercent) })}
				</span>
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.tomorrow_items_scheduled({
					count: String(budget.workCount + budget.routineCount + budget.eventCount)
				})}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.tomorrow_work_projects()}</p>
			<div class="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
				<span class="text-base font-semibold text-blue-600 dark:text-blue-400">
					{formatDuration(budget.workMinutes * 60)}
				</span>
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">
				{budget.workCount === 1
					? m.tomorrow_work_count_one()
					: m.tomorrow_work_count_many({ count: String(budget.workCount) })}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.tomorrow_routines()}</p>
			<div class="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
				<span class="text-base font-semibold text-emerald-600 dark:text-emerald-400">
					{formatDuration(budget.routineMinutes * 60)}
				</span>
				{#if budget.eventMinutes > 0}
					<span class="text-xs text-violet-600 dark:text-violet-400">
						{m.tomorrow_plus_events({ duration: formatDuration(budget.eventMinutes * 60) })}
					</span>
				{/if}
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">
				{budget.routineCount === 1
					? m.tomorrow_routines_projected_one()
					: m.tomorrow_routines_projected_many({ count: String(budget.routineCount) })}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">
				{budget.overbookedMinutes > 0 ? m.tomorrow_over_capacity() : m.tomorrow_free_buffer()}
			</p>
			<div class="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
				<span
					class="text-base font-semibold {budget.overbookedMinutes > 0
						? 'text-destructive'
						: 'text-foreground'}"
				>
					{budget.overbookedMinutes > 0
						? `-${formatDuration(budget.overbookedMinutes * 60)}`
						: formatDuration(budget.freeBufferMinutes * 60)}
				</span>
				{#if budget.overbookedMinutes === 0}
					<span class="text-xs text-muted-foreground">
						{m.tomorrow_percent_free({ percent: String(budget.freePercent) })}
					</span>
				{/if}
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">
				{budget.overbookedMinutes > 0
					? m.tomorrow_postpone_or_trim()
					: m.tomorrow_unscheduled_margin()}
			</p>
		</div>
	</div>

	<!-- Segmented Capacity Bar + Inline Focus Mix -->
	<div class="space-y-1.5">
		<div class="flex h-2 w-full overflow-hidden rounded-full bg-muted">
			{#if workPct > 0}
				<div
					class="h-full bg-blue-500 transition-all"
					style="width: {workPct}%"
					title={m.tomorrow_bar_work({ duration: formatDuration(budget.workMinutes * 60) })}
				></div>
			{/if}
			{#if routinePct > 0}
				<div
					class="h-full bg-emerald-500 transition-all"
					style="width: {routinePct}%"
					title={m.tomorrow_bar_routines({ duration: formatDuration(budget.routineMinutes * 60) })}
				></div>
			{/if}
			{#if eventPct > 0}
				<div
					class="h-full bg-violet-500 transition-all"
					style="width: {eventPct}%"
					title={m.tomorrow_bar_events({ duration: formatDuration(budget.eventMinutes * 60) })}
				></div>
			{/if}
			{#if freePct > 0}
				<div
					class="h-full bg-muted transition-all"
					style="width: {freePct}%"
					title={`${m.tomorrow_free_buffer()}: ${formatDuration(budget.freeBufferMinutes * 60)}`}
				></div>
			{/if}
		</div>

		<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
			<div class="flex flex-wrap items-center gap-3.5 tabular-nums">
				<span class="inline-flex items-center gap-1.5">
					<span class="size-2 rounded-full bg-blue-500"></span>
					{m.tomorrow_bar_work({ duration: formatDuration(budget.workMinutes * 60) })}
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span class="size-2 rounded-full bg-emerald-500"></span>
					{m.tomorrow_bar_routines({ duration: formatDuration(budget.routineMinutes * 60) })}
				</span>
				{#if budget.eventMinutes > 0}
					<span class="inline-flex items-center gap-1.5">
						<span class="size-2 rounded-full bg-violet-500"></span>
						{m.tomorrow_bar_events({ duration: formatDuration(budget.eventMinutes * 60) })}
					</span>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-3 tabular-nums">
				<span class="opacity-70">{m.tomorrow_focus_mix()}</span>
				{#each FOCUS_LEVELS as lvl (lvl)}
					{#if budget.byFocus[lvl] > 0}
						<span class="inline-flex items-center gap-1">
							<span class="size-1.5 rounded-full {FOCUS_LEVEL_META[lvl].dotClass}"></span>
							<span>{FOCUS_LEVEL_META[lvl].label}</span>
							<span class="font-medium text-foreground">
								{formatDuration(budget.byFocus[lvl] * 60)}
							</span>
						</span>
					{/if}
				{/each}
			</div>
		</div>
	</div>
</section>
