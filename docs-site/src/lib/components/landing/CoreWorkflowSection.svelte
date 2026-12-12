<script lang="ts">
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	const STAGES = [
		{
			step: '01',
			phase: 'Plan in Tomorrow',
			route: '/tomorrow',
			icon: Sunrise,
			summary:
				'Build next-day capacity the evening before without execution clutter. Balance work blocks, projected routines, and events against your exact waking window.',
			points: [
				'PlanningBudgetStrip tracks Light, Balanced, Heavy, and Overbooked capacity',
				'Planning Inbox triages Unfinished Today, Todo Backlog, and Upcoming Routines (+2..4d)',
				'Snap after previous (A), inline swap (W), cascade reschedule, and day reflow'
			]
		},
		{
			step: '02',
			phase: 'Execute in Today',
			route: '/',
			icon: LayoutDashboard,
			summary:
				'Focus strictly on the active day. Start live timers or Pomodoro sessions straight from a deduplicated chronological agenda while pacing updates in real time.',
			points: [
				'DailyBudgetCard shows awake time left, upcoming load, free buffer, and pace status',
				'Global persistent active-timer pill stays visible across every page',
				'Session Wrap-Up Dialog logs notes and marks underlying Todos, Blocks, or Events done'
			]
		},
		{
			step: '03',
			phase: 'Review in Calendar & Stats',
			route: '/calendar · /stats',
			icon: BarChart3,
			summary:
				'Zoom out to weekly hourly time-grids and retrospective analytics built on real local calendar days with accurate midnight session splitting.',
			points: [
				'Default Week hourly grid (wakeTime–bedTime) plus Month overview and DayAgendaSheet',
				'Interval-merged wall-clock time separated cleanly from multitasked bonus minutes',
				'Category breakdowns, Focus Level distribution, sleep trend, and 26-week heatmap'
			]
		}
	] as const;
</script>

<section id="workflow" class="scroll-mt-16 border-b border-border/80 py-20 sm:py-24">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
			<div class="max-w-2xl">
				<p class="font-mono text-xs tracking-wider text-muted-foreground uppercase">
					Core Workflow
				</p>
				<h2 class="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
					One closed daily loop. Zero competing surfaces.
				</h2>
				<p class="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
					Every top-level route in Diem owns a single job. You plan calmly in Tomorrow, execute
					without friction in Today, and audit reality in Calendar and Statistics.
				</p>
			</div>

			<a
				href="/docs/daily-workflow"
				class="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
			>
				Read Daily Workflow Guide
				<ArrowRight class="size-3.5" />
			</a>
		</div>

		<div
			class="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-3"
		>
			{#each STAGES as stage (stage.step)}
				{@const Icon = stage.icon}
				<article class="flex flex-col justify-between bg-background p-6 sm:p-7">
					<div>
						<div class="flex items-center justify-between gap-2">
							<span
								class="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground"
							>
								<Icon class="size-4" />
							</span>
							<span class="font-mono text-xs text-muted-foreground tabular-nums">
								{stage.step} · {stage.route}
							</span>
						</div>

						<h3 class="mt-5 text-lg font-semibold tracking-tight text-foreground">
							{stage.phase}
						</h3>

						<p class="mt-2 text-sm leading-6 text-muted-foreground">
							{stage.summary}
						</p>

						<ul
							class="mt-5 space-y-2.5 border-t border-border/70 pt-5 text-xs leading-5 text-muted-foreground"
						>
							{#each stage.points as point (point)}
								<li class="flex items-start gap-2">
									<span class="mt-1.5 size-1 shrink-0 rounded-full bg-foreground/60"></span>
									<span>{point}</span>
								</li>
							{/each}
						</ul>
					</div>
				</article>
			{/each}
		</div>
	</div>
</section>
