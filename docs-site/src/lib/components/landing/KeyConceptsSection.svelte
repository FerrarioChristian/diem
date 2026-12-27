<script lang="ts">
	import FolderKanban from '@lucide/svelte/icons/folder-kanban';
	import Clock from '@lucide/svelte/icons/clock';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Repeat from '@lucide/svelte/icons/repeat';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Moon from '@lucide/svelte/icons/moon';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ScreenshotLightbox from '#lib/components/shared/ScreenshotLightbox.svelte';
	import { reveal, parallax } from '#lib/actions/reveal.js';
</script>

<section id="concepts" class="scroll-mt-16 border-b border-border/80 py-20 sm:py-28">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div use:reveal class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
			<div class="max-w-2xl">
				<p class="font-mono text-xs tracking-wider text-muted-foreground uppercase">Key Concepts</p>
				<h2 class="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
					A unified data model across time, tasks, and habits.
				</h2>
				<p class="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
					No overlapping terminology or parallel task silos. Every item in Today, Tomorrow, and
					Calendar maps cleanly to one well-defined entity.
				</p>
			</div>

			<a
				href="/docs/core-concepts"
				class="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
			>
				Explore Core Concepts
				<ArrowRight class="size-3.5" />
			</a>
		</div>

		<!-- Featured Split Band: Overnight Day Cycle Artwork + Real 26-Week Consistency Heatmap -->
		<div class="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-12">
			<!-- Overnight Day Cycle Editorial Card -->
			<div
				use:reveal={{ delay: 50 }}
				class="flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-[#0d0d0d] lg:col-span-6"
			>
				<div class="relative aspect-[16/9] w-full overflow-hidden">
					<img
						use:parallax={18}
						src="/art/abstract-cycle.jpg"
						alt="Abstract concentric smoked-glass orbital dial symbolizing the overnight circadian day cycle"
						loading="lazy"
						decoding="async"
						class="h-full w-full object-cover object-center"
					/>
					<div
						aria-hidden="true"
						class="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0d0d0d] to-transparent"
					></div>
				</div>

				<div class="p-6 pt-2 sm:p-7 sm:pt-3">
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-2 text-neutral-100">
							<Moon class="size-4 text-neutral-400" />
							<h3 class="text-base font-semibold tracking-tight">Overnight Day Cycle</h3>
						</div>
						<span class="font-mono text-[11px] text-neutral-400">day-cycle.ts</span>
					</div>

					<p class="mt-2.5 text-sm leading-6 text-neutral-400">
						Built for real schedules that cross midnight. When
						<code class="font-mono text-xs text-neutral-200">bedTime</code> wraps past
						<code class="font-mono text-xs text-neutral-200">00:00</code>, Today and Tomorrow stay
						open until <code class="font-mono text-xs text-neutral-200">bedTime + 2h</code>, while
						Statistics splits sessions accurately at true local midnight.
					</p>

					<!-- Overnight Timeline Indicator -->
					<div class="mt-5 border-t border-white/10 pt-4">
						<div
							class="flex items-center justify-between font-mono text-[10px] text-neutral-400 tabular-nums"
						>
							<span>12:00 Wake</span>
							<span>00:00</span>
							<span>04:00 Bed</span>
							<span class="text-neutral-200">06:00 Rollover</span>
						</div>
						<div class="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-white/10">
							<div class="h-full w-[62%] bg-neutral-200/75"></div>
							<div class="h-full w-[26%] bg-neutral-400/45"></div>
							<div class="h-full w-[12%] border-l border-[#0d0d0d] bg-amber-500/75"></div>
						</div>
					</div>
				</div>
			</div>

			<!-- Routines & Consistency Heatmap Real Product Card -->
			<div
				use:reveal={{ delay: 140 }}
				class="flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card/35 lg:col-span-6"
			>
				<div
					class="relative aspect-[16/9] w-full overflow-hidden border-b border-border/80 bg-[#0e0e0e]"
				>
					<img
						src="/screenshots/diem-routines.png"
						alt="Diem Routines screen showing the 26-week Consistency Heatmap and routine metrics"
						loading="lazy"
						decoding="async"
						class="h-full w-full object-cover object-top"
					/>
					<ScreenshotLightbox
						src="/screenshots/diem-routines.png"
						alt="Diem Routines screen showing the 26-week Consistency Heatmap and routine metrics"
						caption="Routines — 26-week Consistency Heatmap & dual-mode Session Runner"
					/>
					<div
						aria-hidden="true"
						class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background/85 to-transparent"
					></div>
				</div>

				<div class="p-6 sm:p-7">
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-2 text-foreground">
							<Repeat class="size-4 text-muted-foreground" />
							<h3 class="text-base font-semibold tracking-tight">Routines &amp; Session Runner</h3>
						</div>
						<span class="font-mono text-[11px] text-muted-foreground">routines</span>
					</div>

					<p class="mt-2.5 text-sm leading-6 text-muted-foreground">
						Floating intervals (<code class="font-mono text-xs text-foreground">
							Every N days
						</code>), fixed ISO weekdays, or monthly dates (<code
							class="font-mono text-xs text-foreground"
						>
							MONTHLY_DATE
						</code>) with inline micro-checklists, Routine Groups, Dual-Mode Session Runner,
						non-destructive archiving, atomic Undo, and a 26-week Consistency Heatmap.
					</p>

					<div
						class="mt-5 flex flex-wrap gap-1.5 border-t border-border/70 pt-4 font-mono text-[11px] text-muted-foreground"
					>
						<span class="rounded border border-border bg-background/70 px-2 py-0.5">
							Calibration / Flow
						</span>
						<span class="rounded border border-border bg-background/70 px-2 py-0.5">
							Monthly Dates
						</span>
						<span class="rounded border border-border bg-background/70 px-2 py-0.5">
							Safe Archive
						</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Four Core Entity Cards (Clean 4-column Architectural Strip) -->
		<div class="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
			<!-- 1. Activities -->
			<div
				use:reveal={{ delay: 40 }}
				class="flex flex-col justify-between rounded-2xl border border-border bg-card/30 p-6"
			>
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground"
						>
							<FolderKanban class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">activities</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activities</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Continuous projects or life areas with no due date. Live timers, categories,
						<code class="font-mono text-xs text-foreground">#context</code> tags, Quick Start pins, and
						Goals attach here.
					</p>
				</div>
				<div
					class="mt-5 border-t border-border/60 pt-3.5 font-mono text-[11px] text-muted-foreground"
				>
					Categories · Tags · Safe Archive
				</div>
			</div>

			<!-- 2. Activity Blocks -->
			<div
				use:reveal={{ delay: 110 }}
				class="flex flex-col justify-between rounded-2xl border border-border bg-card/30 p-6"
			>
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground"
						>
							<Clock class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">WORK_TARGET</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activity Blocks</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Lightweight time allocations (<em class="text-foreground/90">
							“Dedicate 90m to Diem”
						</em>) without inventing artificial todo titles. Renders the Activity name directly with
						duration and optional start time.
					</p>
				</div>
				<div
					class="mt-5 flex items-center justify-between border-t border-border/60 pt-3.5 text-xs text-muted-foreground tabular-nums"
				>
					<span>Diem Core</span>
					<span class="font-mono text-[11px] text-foreground">10:00 · 90m</span>
				</div>
			</div>

			<!-- 3. Activity Todos -->
			<div
				use:reveal={{ delay: 180 }}
				class="flex flex-col justify-between rounded-2xl border border-border bg-card/30 p-6"
			>
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground"
						>
							<ListChecks class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">activity_todos</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activity Todos</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						First-class deliverables with
						<code class="font-mono text-xs text-foreground">priority</code>, distinct
						<code class="font-mono text-xs text-foreground">due_date</code> vs. planned date, interactive
						micro-checklists, duration calibration, and automatic due-soon surfacing.
					</p>
				</div>
				<div
					class="mt-5 border-t border-border/60 pt-3.5 font-mono text-[11px] text-muted-foreground"
				>
					Priority · Due Dates · Checklists
				</div>
			</div>

			<!-- 4. Events -->
			<div
				use:reveal={{ delay: 250 }}
				class="flex flex-col justify-between rounded-2xl border border-border bg-card/30 p-6"
			>
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground"
						>
							<CalendarClock class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">EVENT</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Events</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						External appointments and fixed commitments not tied to an Activity. Accounted for
						automatically in waking capacity, overlap checks, and free-buffer calculations.
					</p>
				</div>
				<div
					class="mt-5 flex items-center justify-between border-t border-border/60 pt-3.5 text-xs text-muted-foreground tabular-nums"
				>
					<span>Dentist</span>
					<span class="font-mono text-[11px] text-foreground">15:00 · 45m</span>
				</div>
			</div>
		</div>
	</div>
</section>
