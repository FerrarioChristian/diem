<script lang="ts">
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { reveal, parallax } from '#lib/actions/reveal.js';

	const STAGES = [
		{
			step: '01',
			phase: 'Plan in Tomorrow',
			route: '/tomorrow',
			icon: Sunrise,
			artwork: '/art/abstract-plan-tomorrow.jpg',
			artworkAlt:
				'Three machined obsidian, brushed titanium, and smoked-glass time blocks seated along a capacity track with free buffer slots remaining',
			summary:
				'Build next-day capacity the evening before without execution clutter. Balance work blocks, projected routines, and events with historical duration calibration.',
			points: [
				'PlanningBudgetStrip tracks Light, Balanced, Heavy, and Overbooked capacity + Focus Mix',
				'Planning Inbox triages Unfinished Today, due-sorted Todo Backlog, and Upcoming Routines (+2..4d)',
				'Snap after previous (A), inline swap (W), day reflow, and 90-day duration calibration hints'
			]
		},
		{
			step: '02',
			phase: 'Execute in Today',
			route: '/',
			icon: LayoutDashboard,
			artwork: '/art/abstract-execute-today.jpg',
			artworkAlt:
				'Minimalist brushed dark titanium mechanical chronograph sculpture with a single silver index hand and muted rose focus indicator',
			summary:
				'Focus strictly on the active day. Launch Stopwatch, Countdown, or Pomodoro timers straight from a calm 2-level agenda while your budget updates live every minute.',
			points: [
				'Live minute-by-minute DailyBudgetCard, Quick Add (C), and upcoming Todo deadlines sidebar',
				'Interactive inline micro-checklists for Routines & Todos synced with running timers',
				'Session Wrap-Up records notes, 1–3 focus quality ratings, and checks off completed items'
			]
		},
		{
			step: '03',
			phase: 'Review in Calendar & Stats',
			route: '/calendar · /stats',
			icon: BarChart3,
			artwork: '/art/abstract-review-stats.jpg',
			artworkAlt:
				'Seven sculpted dark titanium vertical bar monoliths rising from a smoked-glass plinth representing retrospective time telemetry',
			summary:
				'Reschedule visually on an interactive weekly time-grid and audit retrospective analytics built on real local calendar days with midnight splitting.',
			points: [
				'Week grid with 15-min drag-and-drop across days, bottom-edge resize, and Undo toasts',
				'Interval-merged wall-clock time separated cleanly from multitasked bonus minutes',
				'Session Focus Quality (1–3) averages, category charts, sleep trend, and 26-week heatmap'
			]
		}
	] as const;
</script>

<section id="workflow" class="scroll-mt-16 border-b border-border/80 py-20 sm:py-28">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div use:reveal class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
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

		<!-- Editorial Abstract Architecture Strip (Time Blocks on 24h Dial) -->
		<div
			use:reveal={{ delay: 70 }}
			class="mt-12 grid grid-cols-1 overflow-hidden rounded-2xl border border-border bg-[#0d0d0d] lg:grid-cols-12"
		>
			<div class="relative overflow-hidden lg:col-span-7">
				<img
					use:parallax={20}
					src="/art/abstract-timeblocks.jpg"
					alt="Abstract monochrome architectural time blocks arranged around a precision dial ring"
					loading="lazy"
					decoding="async"
					class="h-60 w-full object-cover object-center sm:h-72 lg:h-full"
				/>
				<div
					aria-hidden="true"
					class="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d0d0d] via-transparent to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-[#0d0d0d]"
				></div>
			</div>

			<div class="flex flex-col justify-center p-6 sm:p-8 lg:col-span-5 lg:p-10">
				<p class="font-mono text-[11px] tracking-wider text-neutral-400 uppercase">
					Intentional Separation
				</p>
				<h3 class="mt-2.5 text-xl font-semibold tracking-tight text-neutral-100">
					Decide tonight. Execute without second-guessing tomorrow.
				</h3>
				<p class="mt-3 text-sm leading-6 text-neutral-400">
					When planning and live execution share one screen, you spend the afternoon reorganizing
					lists instead of shipping. Diem splits evening capacity balancing from live execution so
					every active block has clear boundaries and realistic buffer.
				</p>
				<div
					class="mt-6 flex items-center gap-4 border-t border-white/10 pt-5 font-mono text-xs text-neutral-300 tabular-nums"
				>
					<span>Tomorrow → Today</span>
					<span class="text-white/20">/</span>
					<span>Today → Stats</span>
				</div>
			</div>
		</div>

		<!-- 3-Stage Loop Cards with Bespoke Abstract Artworks -->
		<div class="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
			{#each STAGES as stage, idx (stage.step)}
				{@const Icon = stage.icon}
				<article
					use:reveal={{ delay: idx * 110 }}
					class="flex flex-col overflow-hidden rounded-2xl border border-border bg-[#0d0d0d]"
				>
					<!-- Bespoke Thematic Abstract Artwork -->
					<div class="relative aspect-[16/10] w-full overflow-hidden bg-[#0d0d0d]">
						<img
							use:parallax={12}
							src={stage.artwork}
							alt={stage.artworkAlt}
							loading="lazy"
							decoding="async"
							class="h-full w-full object-cover object-center"
						/>
						<div
							aria-hidden="true"
							class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0d0d0d] via-[#0d0d0d]/60 to-transparent"
						></div>
						<span
							class="absolute top-3.5 left-4 inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-black/65 px-2 py-0.5 font-mono text-[11px] text-neutral-200 tabular-nums backdrop-blur-sm"
						>
							{stage.step} · {stage.route}
						</span>
					</div>

					<div class="flex flex-1 flex-col p-6 pt-3">
						<div class="flex items-center gap-2.5">
							<span
								class="inline-flex size-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.03] text-neutral-100"
							>
								<Icon class="size-4" />
							</span>
							<h3 class="text-base font-semibold tracking-tight text-neutral-100">
								{stage.phase}
							</h3>
						</div>

						<p class="mt-3 text-sm leading-6 text-neutral-400">
							{stage.summary}
						</p>

						<ul
							class="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs leading-5 text-neutral-400"
						>
							{#each stage.points as point (point)}
								<li class="flex items-start gap-2">
									<span class="mt-1.5 size-1 shrink-0 rounded-full bg-neutral-400/70"></span>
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
