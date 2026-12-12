<script lang="ts">
	import FolderKanban from '@lucide/svelte/icons/folder-kanban';
	import Clock from '@lucide/svelte/icons/clock';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Repeat from '@lucide/svelte/icons/repeat';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Moon from '@lucide/svelte/icons/moon';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	// Deterministic 14x4 miniature heatmap pattern illustrating the 26w+ Consistency Heatmap
	const HEATMAP_CELLS = [
		1, 2, 1, 0, 2, 3, 2, 1, 2, 3, 2, 1, 3, 3, 2, 3, 2, 1, 0, 2, 3, 2, 1, 2, 3, 3, 2, 3, 1, 1, 3, 2,
		2, 1, 2, 3, 2, 1, 2, 2, 3, 2, 0, 2, 2, 3, 1, 2, 1, 2, 3, 3, 2, 3, 3, 3
	] as const;

	const HEAT_CLASS: Record<number, string> = {
		0: 'bg-muted/70',
		1: 'bg-emerald-500/25',
		2: 'bg-emerald-500/55',
		3: 'bg-emerald-500/90'
	};
</script>

<section id="concepts" class="scroll-mt-16 border-b border-border/80 py-20 sm:py-24">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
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

		<div class="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
			<!-- 1. Activities -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<FolderKanban class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">activities</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activities</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Continuous projects or life areas with no fixed end date. Live sessions, Pomodoro
						blocks, categories, context tags (<code class="font-mono text-xs text-foreground">
							#studio
						</code>), and Goals attach here.
					</p>
				</div>
				<div
					class="mt-5 flex flex-wrap gap-1.5 border-t border-border/60 pt-4 font-mono text-[11px] text-muted-foreground"
				>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">Categories</span>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">Quick Start</span>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">
						Safe Archive
					</span>
				</div>
			</div>

			<!-- 2. Activity Blocks -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<Clock class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">WORK_TARGET</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activity Blocks</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Lightweight time allocations (<em class="text-foreground/90">
							“Dedicate 90 min to Diem Core”
						</em>) without inventing artificial todo titles. Displays the Activity name directly
						with duration and optional start time.
					</p>
				</div>
				<div
					class="mt-5 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground tabular-nums"
				>
					<span>Diem Core</span>
					<span class="font-mono text-[11px] text-foreground">10:00–11:30 · 90m</span>
				</div>
			</div>

			<!-- 3. Activity Todos -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<ListChecks class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">activity_todos</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Activity Todos</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Concrete, completable deliverables scoped inside an Activity with <code
							class="font-mono text-xs text-foreground"
						>
							OPEN
						</code>
						/
						<code class="font-mono text-xs text-foreground">IN_PROGRESS</code> /
						<code class="font-mono text-xs text-foreground">DONE</code>
						states, duration estimates, focus overrides, and wrap-up completion.
					</p>
				</div>
				<div
					class="mt-5 flex flex-wrap gap-1.5 border-t border-border/60 pt-4 font-mono text-[11px] text-muted-foreground"
				>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">TimeSlot</span>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">
						Focus Override
					</span>
					<span class="rounded border border-border bg-background/70 px-2 py-0.5">Backlog</span>
				</div>
			</div>

			<!-- 4. Routines & Groups -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<Repeat class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">routines</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">
						Routines &amp; Session Runner
					</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Floating interval (<code class="font-mono text-xs text-foreground">Every N days</code>)
						or fixed weekday schedules with composable checklists, Routine Groups, Calibration vs.
						Flow Runner, atomic Undo, and a 26-week Consistency Heatmap.
					</p>
				</div>
				<!-- Mini 14x4 Consistency Heatmap -->
				<div class="mt-5 border-t border-border/60 pt-4">
					<div
						class="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums"
					>
						<span>Consistency Heatmap</span>
						<span class="font-mono text-emerald-500">19d streak</span>
					</div>
					<div class="grid grid-cols-14 gap-1" aria-hidden="true">
						{#each HEATMAP_CELLS as level, idx (idx)}
							<span class="aspect-square rounded-[2px] {HEAT_CLASS[level]}"></span>
						{/each}
					</div>
				</div>
			</div>

			<!-- 5. Events -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<CalendarClock class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">EVENT</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Events</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						External appointments and fixed commitments not tied to a tracked project (such as
						meetings or errands). Automatically accounted for in daily capacity, overlap detection,
						and free-buffer calculations.
					</p>
				</div>
				<div
					class="mt-5 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground tabular-nums"
				>
					<span>Dentist appointment</span>
					<span class="font-mono text-[11px] text-foreground">15:00 · 45m</span>
				</div>
			</div>

			<!-- 6. Overnight Day Cycle -->
			<div class="flex flex-col justify-between rounded-xl border border-border bg-card/35 p-6">
				<div>
					<div class="flex items-center justify-between">
						<span
							class="inline-flex size-8 items-center justify-center rounded-md border border-border bg-background text-foreground"
						>
							<Moon class="size-4" />
						</span>
						<span class="font-mono text-[11px] text-muted-foreground">day-cycle.ts</span>
					</div>
					<h3 class="mt-4 text-base font-semibold text-foreground">Overnight Day Cycle</h3>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Built for non-standard schedules. When <code class="font-mono text-xs text-foreground">
							bedTime
						</code>
						crosses midnight, Today and Tomorrow stay open until
						<code class="font-mono text-xs text-foreground">bedTime + 2h</code>, while Stats and
						Calendar split sessions cleanly at
						<code class="font-mono text-xs text-foreground">00:00</code>.
					</p>
				</div>
				<!-- Overnight Visual Timeline Strip -->
				<div class="mt-5 border-t border-border/60 pt-4">
					<div
						class="flex items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums"
					>
						<span>13:00 Wake</span>
						<span>00:00</span>
						<span>04:00 Bed</span>
						<span class="text-foreground">06:00 Rollover</span>
					</div>
					<div class="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
						<div class="h-full w-[62%] bg-foreground/65"></div>
						<div class="h-full w-[26%] bg-foreground/35"></div>
						<div class="h-full w-[12%] border-l border-background bg-amber-500/60"></div>
					</div>
				</div>
			</div>
		</div>
	</div>
</section>
