<script lang="ts">
	import { goto } from '$app/navigation';
	import Clock from '@lucide/svelte/icons/clock';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Moon from '@lucide/svelte/icons/moon';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import DateRangePicker from '#lib/components/shared/DateRangePicker.svelte';
	import WeeklyCategoryChart from '#lib/components/dashboard/WeeklyCategoryChart.svelte';
	import FocusBreakdownCard from '#lib/components/stats/FocusBreakdownCard.svelte';
	import SessionQualityCard from '#lib/components/stats/SessionQualityCard.svelte';
	import SleepTrendChart from '#lib/components/stats/SleepTrendChart.svelte';
	import ConsistencyHeatmap from '#lib/components/routines/ConsistencyHeatmap.svelte';
	import SleepLogDialog from '#lib/components/sleep/SleepLogDialog.svelte';
	import { formatDuration } from '#lib/utils/duration.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let sleepDialogOpen = $state(false);

	let periodLabel = $derived.by(() => {
		if (data.stats.period === 'today') return m.common_today();
		if (data.stats.period === 'month') return m.activity_details_stats_month();
		if (data.stats.period === 'custom') {
			return data.stats.rangeStartStr === data.stats.rangeEndStr
				? data.stats.rangeStartStr
				: `${data.stats.rangeStartStr} → ${data.stats.rangeEndStr}`;
		}
		return m.stats_period_week();
	});

	let maxActivitySeconds = $derived(Math.max(1, ...data.stats.topActivities.map((a) => a.seconds)));
	let maxTodoSeconds = $derived(Math.max(1, ...data.stats.topTodos.map((t) => t.seconds)));
</script>

<svelte:head>
	<title>{m.stats_title()} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-8">
	<!-- Header + Period Switcher -->
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div class="space-y-1">
			<h1 class="text-2xl font-semibold tracking-tight">{m.stats_title()}</h1>
			<p class="text-sm text-muted-foreground">{m.stats_subtitle()}</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div class="flex items-center gap-0.5 rounded-xl border bg-muted/40 p-0.5">
				<Button
					href="/stats?period=today"
					size="xs"
					variant={data.stats.period === 'today' ? 'default' : 'ghost'}
				>
					{m.common_today()}
				</Button>
				<Button
					href="/stats?period=week"
					size="xs"
					variant={data.stats.period === 'week' ? 'default' : 'ghost'}
				>
					{m.stats_period_week()}
				</Button>
				<Button
					href="/stats?period=month"
					size="xs"
					variant={data.stats.period === 'month' ? 'default' : 'ghost'}
				>
					{m.activity_details_stats_month()}
				</Button>
			</div>
			<DateRangePicker
				from={data.stats.rangeStartStr}
				to={data.stats.rangeEndStr}
				isActive={data.stats.period === 'custom'}
				onRangeSelect={(from, to) => {
					goto(`/stats?period=custom&from=${from}&to=${to}`);
				}}
			/>
		</div>
	</div>

	<!-- Unified KPI Strip -->
	<div
		class="grid grid-cols-2 divide-y divide-border/60 rounded-2xl border bg-card/40 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
	>
		<div class="p-4 sm:p-5">
			<div class="flex items-center justify-between gap-2">
				<p class="text-xs font-medium text-muted-foreground">{m.stats_kpi_wall_clock()}</p>
				<Clock class="size-3.5 text-muted-foreground" />
			</div>
			<p class="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
				{formatDuration(data.stats.wallClockSeconds)}
			</p>
			<p class="mt-1 text-xs text-muted-foreground">
				{m.stats_kpi_wall_clock_sub({ period: periodLabel })}
			</p>
		</div>

		<div class="p-4 sm:p-5">
			<div class="flex items-center justify-between gap-2">
				<p class="text-xs font-medium text-muted-foreground">{m.stats_kpi_attributed()}</p>
				<Sparkles class="size-3.5 text-emerald-500" />
			</div>
			<p class="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
				{formatDuration(data.stats.rawAttributedSeconds)}
			</p>
			<p class="mt-1 text-xs text-muted-foreground">
				{#if data.stats.multitaskedBonusSeconds > 0}
					{m.stats_kpi_multitask_overlap({
						duration: formatDuration(data.stats.multitaskedBonusSeconds)
					})}
				{:else}
					{m.stats_kpi_no_overlap()}
				{/if}
			</p>
		</div>

		<div class="p-4 sm:p-5">
			<div class="flex items-center justify-between gap-2">
				<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_on_time()}</p>
				<Repeat class="size-3.5 text-emerald-500" />
			</div>
			<p
				class="mt-2 font-mono text-2xl font-semibold tracking-tight text-emerald-600 tabular-nums sm:text-3xl dark:text-emerald-400"
			>
				{data.stats.routineStats.onTimeRatePercent}%
			</p>
			<p class="mt-1 text-xs text-muted-foreground">
				{m.stats_routines_this_week({
					count: String(data.stats.routineStats.completedThisWeekCount)
				})}
			</p>
		</div>

		<div class="p-4 sm:p-5">
			<div class="flex items-center justify-between gap-2">
				<p class="text-xs font-medium text-muted-foreground">{m.sleep_avg_7d()}</p>
				<Moon class="size-3.5 text-indigo-500" />
			</div>
			<p class="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
				{data.stats.sleep.average7dMinutes
					? formatDuration(data.stats.sleep.average7dMinutes * 60)
					: '—'}
			</p>
			<p class="mt-1 text-xs text-muted-foreground">
				{m.stats_sleep_target_sub({
					duration: formatDuration(data.stats.sleepTargetMinutes * 60)
				})}
			</p>
		</div>
	</div>

	<!-- Charts Row: Category Breakdown + Focus Mix -->
	<div class="grid gap-6 lg:grid-cols-12">
		<div class="rounded-2xl border bg-card/30 p-5 lg:col-span-7">
			<div class="mb-4 space-y-1">
				<h2 class="text-sm font-semibold tracking-tight">{m.dashboard_category_chart_title()}</h2>
				<p class="text-xs text-muted-foreground">
					{m.stats_category_chart_desc({ period: periodLabel })}
				</p>
			</div>
			<WeeklyCategoryChart breakdown={data.stats.categoryBreakdown} />
		</div>

		<FocusBreakdownCard breakdown={data.stats.focusBreakdown} class="lg:col-span-5" />
	</div>

	<!-- Session Focus Quality Breakdown -->
	<SessionQualityCard summary={data.stats.qualitySummary} />

	<!-- Ranked Lists: Top Activities & Top Todos (no raw tables) -->
	<div class="grid gap-8 lg:grid-cols-2">
		<section class="space-y-3">
			<div class="flex items-center justify-between">
				<h2 class="text-sm font-semibold tracking-tight">
					{m.stats_top_activities_title({ period: periodLabel })}
				</h2>
				<span class="font-mono text-xs text-muted-foreground tabular-nums">
					{data.stats.topActivities.length}
				</span>
			</div>

			{#if data.stats.topActivities.length === 0}
				<div
					class="rounded-2xl border border-dashed py-10 text-center text-sm text-muted-foreground"
				>
					{m.stats_top_activities_empty()}
				</div>
			{:else}
				<div class="divide-y divide-border/50 border-t">
					{#each data.stats.topActivities as act (`${act.kind}:${act.id}`)}
						{@const focus = getFocusMeta(act.focusLevel)}
						{@const color = getCategoryColor(act.categoryColor)}
						{@const pct = Math.max(4, Math.round((act.seconds / maxActivitySeconds) * 100))}
						<div class="space-y-1.5 py-2.5">
							<div class="flex items-center justify-between gap-3">
								<div class="flex min-w-0 items-center gap-2">
									<span class="size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
									></span>
									<a
										href={act.kind === 'ROUTINE' ? `/routines/${act.id}` : `/activities/${act.id}`}
										class="truncate text-sm font-medium hover:underline"
									>
										{act.name}
									</a>
									{#if act.kind === 'ROUTINE'}
										<Badge variant="secondary" class="h-4.5 px-1.5 text-xs font-normal">
											{m.active_sessions_routine_badge()}
										</Badge>
									{/if}
									{#if act.categoryName}
										<span
											class="hidden items-center gap-1 text-xs text-muted-foreground sm:inline-flex"
										>
											<span class="size-1.5 rounded-full {color.dotClass}"></span>
											{act.categoryName}
										</span>
									{/if}
									{#if act.avgQuality !== null}
										<Badge
											variant="outline"
											class="hidden h-4.5 gap-1 px-1.5 font-mono text-xs font-normal tabular-nums sm:inline-flex"
											title={m.session_quality_label()}
										>
											<span
												class="size-1.5 rounded-full {act.avgQuality >= 2.5
													? 'bg-emerald-500'
													: act.avgQuality >= 1.7
														? 'bg-sky-500'
														: 'bg-amber-500'}"
											></span>
											{act.avgQuality.toFixed(1)}/3
										</Badge>
									{/if}
								</div>
								<span class="shrink-0 font-mono text-sm font-medium tabular-nums">
									{formatDuration(act.seconds)}
								</span>
							</div>
							<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
								<div
									class="h-full rounded-full {color.dotClass} opacity-75"
									style="width: {pct}%"
								></div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<section class="space-y-3">
			<div class="flex items-center justify-between">
				<h2 class="text-sm font-semibold tracking-tight">
					{m.stats_top_todos_title({ period: periodLabel })}
				</h2>
				<span class="font-mono text-xs text-muted-foreground tabular-nums">
					{data.stats.topTodos.length}
				</span>
			</div>

			{#if data.stats.topTodos.length === 0}
				<div
					class="rounded-2xl border border-dashed py-10 text-center text-sm text-muted-foreground"
				>
					{m.stats_top_todos_empty()}
				</div>
			{:else}
				<div class="divide-y divide-border/50 border-t">
					{#each data.stats.topTodos as todo (todo.id)}
						{@const pct = Math.max(4, Math.round((todo.seconds / maxTodoSeconds) * 100))}
						<div class="space-y-1.5 py-2.5">
							<div class="flex items-center justify-between gap-3">
								<div class="min-w-0 flex-1">
									<div class="flex items-center gap-2">
										<a
											href="/activities/{todo.activityId}/todos/{todo.id}"
											class="truncate text-sm font-medium hover:underline"
										>
											{todo.title}
										</a>
										<a
											href="/activities/{todo.activityId}"
											class="hidden shrink-0 text-xs text-muted-foreground hover:underline sm:inline"
										>
											· {todo.activityName}
										</a>
									</div>
								</div>
								<span class="shrink-0 font-mono text-sm font-medium tabular-nums">
									{formatDuration(todo.seconds)}
								</span>
							</div>
							<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
								<div class="h-full rounded-full bg-primary/65" style="width: {pct}%"></div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	</div>

	<!-- Sleep Trend Panel -->
	<div class="rounded-2xl border bg-card/30 p-5">
		<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
			<div class="space-y-1">
				<h2 class="text-sm font-semibold tracking-tight">{m.stats_sleep_trend_title()}</h2>
				<p class="text-xs text-muted-foreground">{m.stats_sleep_trend_desc()}</p>
			</div>
			<Button variant="outline" size="sm" onclick={() => (sleepDialogOpen = true)}>
				<Moon class="size-3.5 text-indigo-500" />
				{data.stats.sleep.todayLog ? m.sleep_edit() : m.sleep_log()}
			</Button>
		</div>
		<SleepTrendChart
			data={data.stats.sleep.trend14Days}
			targetMinutes={data.stats.sleepTargetMinutes}
		/>
	</div>

	<!-- Routine Consistency Heatmap -->
	<ConsistencyHeatmap
		rawCompletions={data.stats.heatmapRawCompletions}
		routines={data.stats.heatmapRoutines}
		todayStr={data.stats.todayStr}
	/>
</div>

<SleepLogDialog
	bind:open={sleepDialogOpen}
	dateStr={data.stats.todayStr}
	defaultBedTime={data.user.bedTime}
	defaultWakeTime={data.user.wakeTime}
	existing={data.stats.sleep.todayLog}
	onClose={() => (sleepDialogOpen = false)}
/>
