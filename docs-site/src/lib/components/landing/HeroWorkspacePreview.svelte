<script lang="ts">
	import { onMount } from 'svelte';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Check from '@lucide/svelte/icons/check';
	import Moon from '@lucide/svelte/icons/moon';
	import Layers from '@lucide/svelte/icons/layers';
	import Layers2 from '@lucide/svelte/icons/layers-2';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Terminal from '@lucide/svelte/icons/terminal';
	import Search from '@lucide/svelte/icons/search';
	import Plus from '@lucide/svelte/icons/plus';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import * as Kbd from '#lib/components/ui/kbd/index.js';

	type PreviewTab = 'today' | 'tomorrow' | 'command';

	interface MockAgendaItem {
		id: string;
		start: string;
		end: string;
		title: string;
		badge: string;
		badgeTone: 'activity' | 'routine' | 'neutral';
		focus: 'HIGH' | 'MEDIUM' | 'LOW';
		durationMin: number;
		tag?: string;
		parallel?: boolean;
		done: boolean;
	}

	let activeTab = $state<PreviewTab>('today');
	let runningId = $state<string>('item-1');
	let elapsedSec = $state<number>(2538); // 00:42:18
	let pulledRoutine = $state<boolean>(false);

	let todayItems = $state<MockAgendaItem[]>([
		{
			id: 'item-1',
			start: '14:00',
			end: '15:30',
			title: 'Implement schedule cascade & day reflow',
			badge: 'Diem Core',
			badgeTone: 'activity',
			focus: 'HIGH',
			durationMin: 90,
			tag: 'studio',
			done: false
		},
		{
			id: 'item-2',
			start: '16:00',
			end: '16:45',
			title: 'Review MCP eval matrix & token scopes',
			badge: 'Activity Block',
			badgeTone: 'neutral',
			focus: 'MEDIUM',
			durationMin: 45,
			tag: 'backend',
			done: false
		},
		{
			id: 'item-3',
			start: '17:30',
			end: '18:00',
			title: 'Mobility & strength warm-up',
			badge: 'Evening Reset',
			badgeTone: 'routine',
			focus: 'LOW',
			durationMin: 30,
			parallel: true,
			done: false
		},
		{
			id: 'item-4',
			start: '11:00',
			end: '12:15',
			title: 'Write Drizzle migration for PAT scopes',
			badge: 'Diem Core',
			badgeTone: 'activity',
			focus: 'HIGH',
			durationMin: 75,
			done: true
		}
	]);

	const FOCUS_DOT: Record<'HIGH' | 'MEDIUM' | 'LOW', string> = {
		HIGH: 'bg-rose-500',
		MEDIUM: 'bg-amber-500',
		LOW: 'bg-emerald-500'
	};

	const FOCUS_LABEL: Record<'HIGH' | 'MEDIUM' | 'LOW', string> = {
		HIGH: 'Deep Focus',
		MEDIUM: 'Medium Focus',
		LOW: 'No Brain'
	};

	onMount(() => {
		const interval = window.setInterval(() => {
			if (runningId) {
				elapsedSec += 1;
			}
		}, 1000);
		return () => window.clearInterval(interval);
	});

	function formatClock(totalSeconds: number): string {
		const h = Math.floor(totalSeconds / 3600);
		const m = Math.floor((totalSeconds % 3600) / 60);
		const s = totalSeconds % 60;
		const mm = String(m).padStart(2, '0');
		const ss = String(s).padStart(2, '0');
		return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
	}

	function toggleTimer(id: string) {
		if (runningId === id) {
			runningId = '';
		} else {
			runningId = id;
			elapsedSec = id === 'item-1' ? 2538 : 142;
		}
	}

	function toggleDone(id: string) {
		todayItems = todayItems.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
		if (runningId === id) runningId = '';
	}

	let doneCount = $derived(todayItems.filter((i) => i.done).length + 4);
	let totalCount = $derived(todayItems.length + 4);
	let donePercent = $derived(Math.round((doneCount / totalCount) * 100));
	let upcomingMin = $derived(
		todayItems.filter((i) => !i.done).reduce((sum, i) => sum + i.durationMin, 0)
	);
	let freeMin = $derived(Math.max(0, 500 - upcomingMin));
	let upcomingPct = $derived(Math.min(52, Math.round((upcomingMin / 960) * 100)));
	let freePct = $derived(Math.max(0, 100 - 48 - upcomingPct));

	let tomorrowRoutineMin = $derived(pulledRoutine ? 115 : 90);
	let tomorrowTotalMin = $derived(270 + tomorrowRoutineMin + 45);
	let tomorrowFreeMin = $derived(960 - tomorrowTotalMin);
	let tomorrowUtilPct = $derived(Math.round((tomorrowTotalMin / 960) * 100));

	let activeSessionItem = $derived(todayItems.find((i) => i.id === runningId) ?? null);

	function fmtHm(mins: number): string {
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		if (h === 0) return `${m}m`;
		if (m === 0) return `${h}h`;
		return `${h}h ${m}m`;
	}
</script>

<div class="mx-auto w-full max-w-5xl">
	<!-- Mode Switcher Pill Bar above Preview Frame -->
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<div
			role="tablist"
			aria-label="Interactive product preview modes"
			class="inline-flex items-center rounded-lg border border-border bg-card/70 p-1"
		>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'today'}
				onclick={() => (activeTab = 'today')}
				class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors {activeTab ===
				'today'
					? 'bg-muted text-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<LayoutDashboard class="size-3.5" />
				Today Execution
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'tomorrow'}
				onclick={() => (activeTab = 'tomorrow')}
				class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors {activeTab ===
				'tomorrow'
					? 'bg-muted text-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Sunrise class="size-3.5" />
				Tomorrow Planner
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'command'}
				onclick={() => (activeTab = 'command')}
				class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors {activeTab ===
				'command'
					? 'bg-muted text-foreground'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Terminal class="size-3.5" />
				⌘K &amp; MCP
			</button>
		</div>

		<p class="hidden text-xs text-muted-foreground sm:block">
			Interactive preview — toggle timers, check items, or pull routines into tomorrow.
		</p>
	</div>

	<!-- Desktop Application Shell Frame -->
	<div
		class="overflow-hidden rounded-xl border border-border bg-background shadow-2xl shadow-black/50"
	>
		<!-- Window Chrome + Diem TopHeader -->
		<div
			class="flex h-11 items-center justify-between border-b border-border bg-card/60 px-3.5 sm:px-4"
		>
			<div class="flex items-center gap-3">
				<div class="flex items-center gap-1.5" aria-hidden="true">
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
				</div>
				<div class="hidden h-3.5 w-px bg-border sm:block"></div>
				<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
					<span class="font-medium text-foreground">Diem</span>
					<span>/</span>
					<span class="font-mono text-[11px]">
						{activeTab === 'today'
							? 'today'
							: activeTab === 'tomorrow'
								? 'tomorrow'
								: 'command-palette'}
					</span>
				</div>
			</div>

			<!-- Persistent Active Timer Pill (real Diem header feature) -->
			<div class="flex items-center gap-2">
				{#if activeSessionItem}
					<button
						type="button"
						onclick={() => toggleTimer(activeSessionItem.id)}
						class="inline-flex h-6 items-center gap-1.5 rounded-md border border-border bg-muted/80 px-2 text-[11px] font-medium text-foreground tabular-nums transition-colors hover:bg-muted"
						title="Click to stop active timer"
					>
						<span class="size-1.5 animate-pulse rounded-full bg-rose-500"></span>
						<span class="hidden max-w-28 truncate sm:inline">{activeSessionItem.badge}</span>
						<span class="font-mono text-foreground">{formatClock(elapsedSec)}</span>
						<Square class="size-2.5 fill-current text-muted-foreground" />
					</button>
				{:else}
					<span
						class="inline-flex h-6 items-center gap-1.5 rounded-md border border-border/70 px-2 text-[11px] text-muted-foreground"
					>
						No active timer
					</span>
				{/if}

				<span
					class="hidden items-center gap-1 rounded border border-border/80 bg-background/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex"
				>
					⌘K
				</span>
			</div>
		</div>

		<!-- App Body: Mini Sidebar + Main Canvas -->
		<div class="grid min-h-[410px] grid-cols-1 md:grid-cols-12">
			<!-- Left Rail (mirrors AppSidebar.svelte) -->
			<aside
				aria-label="Preview navigation"
				class="hidden border-r border-border bg-sidebar/70 p-3 md:col-span-2 md:flex md:flex-col md:justify-between"
			>
				<div class="space-y-4">
					<div class="flex items-center gap-2 px-1.5 py-1">
						<span
							class="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
						>
							<DiemLogo class="size-3.5" />
						</span>
						<div class="min-w-0">
							<p class="truncate text-xs leading-tight font-semibold text-foreground">Diem</p>
							<p class="truncate text-[10px] text-muted-foreground">Personal</p>
						</div>
					</div>

					<div class="space-y-0.5">
						<p class="px-2 pb-1 text-[10px] font-medium text-muted-foreground">Overview</p>
						<button
							type="button"
							onclick={() => (activeTab = 'today')}
							class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors {activeTab ===
							'today'
								? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
								: 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground'}"
						>
							<LayoutDashboard class="size-3.5 shrink-0" />
							<span>Today</span>
						</button>
						<button
							type="button"
							onclick={() => (activeTab = 'tomorrow')}
							class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors {activeTab ===
							'tomorrow'
								? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
								: 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground'}"
						>
							<Sunrise class="size-3.5 shrink-0" />
							<span>Tomorrow</span>
						</button>
						<div
							class="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground/75"
						>
							<CalendarDays class="size-3.5 shrink-0" />
							<span>Calendar</span>
						</div>
						<div
							class="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground/75"
						>
							<BarChart3 class="size-3.5 shrink-0" />
							<span>Statistics</span>
						</div>
					</div>

					<div class="space-y-0.5">
						<p class="px-2 pb-1 text-[10px] font-medium text-muted-foreground">Workspace</p>
						<div
							class="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground/75"
						>
							<ListChecks class="size-3.5 shrink-0" />
							<span>Activities</span>
						</div>
						<div
							class="flex items-center justify-between rounded-md px-2 py-1.5 text-xs text-muted-foreground/75"
						>
							<span class="inline-flex items-center gap-2">
								<Repeat class="size-3.5 shrink-0" />
								<span>Routines</span>
							</span>
							<span class="font-mono text-[10px] text-foreground/70">2</span>
						</div>
					</div>
				</div>

				<div class="border-t border-border/70 pt-2.5">
					<p class="px-2 font-mono text-[10px] text-muted-foreground">@demo</p>
				</div>
			</aside>

			<!-- Main Viewport -->
			<div class="p-4 sm:p-5 md:col-span-10">
				{#if activeTab === 'today'}
					<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
						<!-- Left: DailyBudgetCard + Scheduled Agenda -->
						<div class="space-y-4 lg:col-span-8">
							<!-- DailyBudgetCard replica -->
							<div class="space-y-3 border-b border-border pb-4">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex flex-wrap items-center gap-2">
										<h2 class="text-base font-semibold tracking-tight text-foreground">
											Today · Fri, Dec 12
										</h2>
										<span
											class="inline-flex h-5 items-center rounded-md border border-border bg-muted/70 px-2 text-[11px] font-medium text-foreground"
										>
											On track
										</span>
										<span
											class="inline-flex h-5 items-center gap-1 rounded-md border border-border/70 px-2 text-[11px] text-muted-foreground tabular-nums"
										>
											<Moon class="size-3" />
											7h 45m
										</span>
									</div>
									<span class="text-xs text-muted-foreground tabular-nums">09:30 → 01:30</span>
								</div>

								<div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
									<div>
										<p class="text-[11px] text-muted-foreground">Awake time left</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											8h 20m <span class="text-xs font-normal text-muted-foreground">52%</span>
										</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Scheduled done</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											{donePercent}%
											<span class="text-xs font-normal text-muted-foreground">
												{doneCount}/{totalCount}
											</span>
										</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Upcoming load</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											{fmtHm(upcomingMin)}
										</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Free time left</p>
										<p
											class="mt-0.5 text-sm font-semibold text-emerald-500 tabular-nums dark:text-emerald-400"
										>
											{fmtHm(freeMin)}
										</p>
									</div>
								</div>

								<!-- Waking Timeline Bar -->
								<div class="space-y-1.5">
									<div class="flex h-2 w-full overflow-hidden rounded-full bg-muted">
										<div class="h-full bg-foreground/25 transition-all" style="width: 48%"></div>
										<div
											class="h-full bg-foreground/75 transition-all"
											style="width: {upcomingPct}%"
										></div>
										<div
											class="h-full bg-emerald-500/35 transition-all"
											style="width: {freePct}%"
										></div>
									</div>
									<div
										class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums"
									>
										<div class="flex items-center gap-3">
											<span class="inline-flex items-center gap-1.5">
												<span class="size-1.5 rounded-full bg-foreground/30"></span>
												48% elapsed
											</span>
											<span class="inline-flex items-center gap-1.5">
												<span class="size-1.5 rounded-full bg-foreground/80"></span>
												{fmtHm(upcomingMin)} upcoming
											</span>
											<span class="inline-flex items-center gap-1.5">
												<span class="size-1.5 rounded-full bg-emerald-500/60"></span>
												{fmtHm(freeMin)} free
											</span>
										</div>
										<span class="font-mono text-[10px] opacity-75">Overnight rollover 03:30</span>
									</div>
								</div>
							</div>

							<!-- Scheduled Agenda Rows -->
							<div class="space-y-1">
								<div class="flex items-center justify-between pb-1">
									<p class="text-xs font-medium text-muted-foreground">Scheduled</p>
									<span class="font-mono text-[10px] text-muted-foreground">
										S timer · X done · J/K nav
									</span>
								</div>

								<div class="divide-y divide-border/70 border-t border-border/70">
									{#each todayItems as item (item.id)}
										{@const isRunning = runningId === item.id}
										<div
											class="flex items-center justify-between gap-3 py-2.5 transition-colors {item.done
												? 'opacity-50'
												: ''}"
										>
											<div class="flex min-w-0 flex-1 items-center gap-2.5">
												<div class="w-11 shrink-0 leading-tight tabular-nums">
													<span class="block text-xs font-medium text-foreground">
														{item.start}
													</span>
													<span class="block text-[10px] text-muted-foreground">{item.end}</span>
												</div>

												<button
													type="button"
													onclick={() => toggleTimer(item.id)}
													aria-label={isRunning ? 'Stop timer' : 'Start timer'}
													class="flex size-7 shrink-0 items-center justify-center rounded-md border transition-colors {isRunning
														? 'border-destructive/50 bg-destructive text-white'
														: 'border-border bg-secondary text-foreground hover:bg-primary hover:text-primary-foreground'}"
												>
													{#if isRunning}
														<Square class="size-2.5 fill-current" />
													{:else}
														<Play class="size-3 fill-current" />
													{/if}
												</button>

												<div class="min-w-0 flex-1">
													<div class="flex flex-wrap items-center gap-1.5">
														<span
															class="size-2 shrink-0 rounded-full {FOCUS_DOT[item.focus]}"
															title={FOCUS_LABEL[item.focus]}
														></span>
														<span
															class="truncate text-xs font-medium text-foreground {item.done
																? 'line-through'
																: ''}"
														>
															{item.title}
														</span>
														<span
															class="hidden rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline-flex"
														>
															{item.badge}
														</span>
													</div>
													<div
														class="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums"
													>
														<span>~{item.durationMin}m</span>
														{#if item.tag}
															<span>#{item.tag}</span>
														{/if}
														{#if item.parallel}
															<span class="inline-flex items-center gap-0.5">
																<Layers2 class="size-3" />
																Parallel
															</span>
														{/if}
													</div>
												</div>
											</div>

											<button
												type="button"
												onclick={() => toggleDone(item.id)}
												aria-label={item.done ? 'Mark incomplete' : 'Mark complete'}
												class="flex size-6 shrink-0 items-center justify-center rounded border transition-colors {item.done
													? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
													: 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground'}"
											>
												<Check class="size-3.5" />
											</button>
										</div>
									{/each}
								</div>
							</div>
						</div>

						<!-- Right Sidebar: Quick Start + Routine Groups -->
						<div
							class="space-y-5 border-t border-border pt-4 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5"
						>
							<div class="space-y-2">
								<p class="text-xs font-medium text-muted-foreground">Quick Start</p>
								<div class="space-y-1.5">
									{#each [{ name: 'Diem Core', cat: 'Engineering', focus: 'HIGH' as const, id: 'item-1' }, { name: 'Architecture Notes', cat: 'Writing', focus: 'MEDIUM' as const, id: 'item-2' }, { name: 'Inbox Zero', cat: 'Admin', focus: 'LOW' as const, id: 'item-3' }] as quick (quick.name)}
										<button
											type="button"
											onclick={() => toggleTimer(quick.id)}
											class="flex w-full items-center justify-between rounded-md border border-border/80 bg-card/50 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
										>
											<div class="flex min-w-0 items-center gap-2">
												<span class="size-2 shrink-0 rounded-full {FOCUS_DOT[quick.focus]}"></span>
												<div class="min-w-0">
													<p class="truncate text-xs font-medium text-foreground">{quick.name}</p>
													<p class="truncate text-[10px] text-muted-foreground">{quick.cat}</p>
												</div>
											</div>
											<Play class="size-3 shrink-0 text-muted-foreground" />
										</button>
									{/each}
								</div>
							</div>

							<div class="space-y-2 border-t border-border/70 pt-4">
								<p class="text-xs font-medium text-muted-foreground">Routine Groups</p>
								<div class="space-y-1.5">
									<div
										class="flex items-center justify-between rounded-md border border-border/80 bg-card/50 px-2.5 py-2"
									>
										<div class="flex items-center gap-2">
											<Layers class="size-3.5 text-muted-foreground" />
											<div>
												<p class="text-xs font-medium text-foreground">Morning Ramp</p>
												<p class="text-[10px] text-muted-foreground tabular-nums">3/3 done · 24m</p>
											</div>
										</div>
										<span class="font-mono text-[10px] text-emerald-500">Done</span>
									</div>
									<div
										class="flex items-center justify-between rounded-md border border-border/80 bg-card/50 px-2.5 py-2"
									>
										<div class="flex items-center gap-2">
											<Layers class="size-3.5 text-muted-foreground" />
											<div>
												<p class="text-xs font-medium text-foreground">Evening Reset</p>
												<p class="text-[10px] text-muted-foreground tabular-nums">2 steps · ~30m</p>
											</div>
										</div>
										<span class="font-mono text-[10px] text-muted-foreground">Flow</span>
									</div>
								</div>
							</div>
						</div>
					</div>
				{:else if activeTab === 'tomorrow'}
					<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
						<!-- Left: PlanningBudgetStrip + Scheduled Tomorrow -->
						<div class="space-y-4 lg:col-span-8">
							<div class="space-y-3 border-b border-border pb-4">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										<h2 class="text-base font-semibold tracking-tight text-foreground">
											Tomorrow · Sat, Dec 13
										</h2>
										<span
											class="inline-flex h-5 items-center rounded-md border border-border bg-muted/70 px-2 text-[11px] font-medium text-foreground"
										>
											Balanced
										</span>
									</div>
									<span class="text-xs text-muted-foreground tabular-nums">
										09:30–01:30 · 16h awake
									</span>
								</div>

								<div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
									<div>
										<p class="text-[11px] text-muted-foreground">Total planned</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											{fmtHm(tomorrowTotalMin)}
											<span class="text-xs font-normal text-muted-foreground">
												{tomorrowUtilPct}%
											</span>
										</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Work &amp; projects</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">4h 30m</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Routines + events</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											{fmtHm(tomorrowRoutineMin)}
											<span class="text-xs font-normal text-muted-foreground">+45m</span>
										</p>
									</div>
									<div>
										<p class="text-[11px] text-muted-foreground">Free buffer</p>
										<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
											{fmtHm(tomorrowFreeMin)}
										</p>
									</div>
								</div>

								<!-- Segmented Capacity Bar + Focus Mix -->
								<div class="space-y-1.5">
									<div class="flex h-2 w-full overflow-hidden rounded-full bg-muted">
										<div class="h-full bg-foreground/85 transition-all" style="width: 28%"></div>
										<div
											class="h-full bg-emerald-500/70 transition-all"
											style="width: {Math.round((tomorrowRoutineMin / 960) * 100)}%"
										></div>
										<div class="h-full bg-foreground/40 transition-all" style="width: 5%"></div>
									</div>
									<div
										class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums"
									>
										<div class="flex items-center gap-3">
											<span>Work 4h 30m</span>
											<span>Routines {fmtHm(tomorrowRoutineMin)}</span>
											<span>Events 45m</span>
										</div>
										<div class="flex items-center gap-2.5">
											<span class="inline-flex items-center gap-1">
												<span class="size-1.5 rounded-full bg-rose-500"></span>
												3h Deep
											</span>
											<span class="inline-flex items-center gap-1">
												<span class="size-1.5 rounded-full bg-amber-500"></span>
												1h 30m Med
											</span>
											<span class="inline-flex items-center gap-1">
												<span class="size-1.5 rounded-full bg-emerald-500"></span>
												{fmtHm(tomorrowRoutineMin)} Low
											</span>
										</div>
									</div>
								</div>
							</div>

							<div class="divide-y divide-border/70 border-t border-border/70">
								{#each [{ start: '10:00', end: '12:00', title: 'Diem Core', kind: 'Activity Block', focus: 'HIGH' as const, dur: '120m' }, { start: '14:00', end: '15:00', title: 'Write API token scope docs', kind: 'Activity Todo', focus: 'HIGH' as const, dur: '60m' }, { start: '16:30', end: '17:15', title: 'Dentist appointment', kind: 'Event', focus: 'LOW' as const, dur: '45m' }] as row (row.title)}
									<div class="flex items-center justify-between gap-3 py-2.5">
										<div class="flex items-center gap-3">
											<div class="w-11 leading-tight tabular-nums">
												<span class="block text-xs font-medium text-foreground">{row.start}</span>
												<span class="block text-[10px] text-muted-foreground">{row.end}</span>
											</div>
											<span class="size-2 rounded-full {FOCUS_DOT[row.focus]}"></span>
											<div>
												<p class="text-xs font-medium text-foreground">{row.title}</p>
												<p class="text-[11px] text-muted-foreground tabular-nums">
													{row.kind} · ~{row.dur}
												</p>
											</div>
										</div>
										<Kbd.Root class="hidden text-[10px] sm:inline-flex">A</Kbd.Root>
									</div>
								{/each}

								{#if pulledRoutine}
									<div
										class="-mx-2 flex items-center justify-between gap-3 rounded bg-muted/30 px-2 py-2.5"
									>
										<div class="flex items-center gap-3">
											<div class="w-11 leading-tight tabular-nums">
												<span class="block text-xs font-medium text-foreground">18:00</span>
												<span class="block text-[10px] text-muted-foreground">18:25</span>
											</div>
											<span class="size-2 rounded-full bg-emerald-500"></span>
											<div>
												<p class="text-xs font-medium text-foreground">
													Weekly backup &amp; log audit
												</p>
												<p class="text-[11px] text-muted-foreground tabular-nums">
													Pulled routine · ~25m
												</p>
											</div>
										</div>
										<span class="font-mono text-[10px] text-emerald-500">Pulled</span>
									</div>
								{/if}
							</div>
						</div>

						<!-- Right Sidebar: Planning Inbox -->
						<div
							class="space-y-4 border-t border-border pt-4 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5"
						>
							<div class="space-y-2">
								<p class="text-xs font-medium text-muted-foreground">Upcoming Routines (+2..4d)</p>
								<div class="rounded-md border border-border/80 bg-card/50 p-3">
									<div class="flex items-start justify-between gap-2">
										<div>
											<p class="text-xs font-medium text-foreground">
												Weekly backup &amp; log audit
											</p>
											<p class="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
												Due in +2d · ~25m
											</p>
										</div>
										<button
											type="button"
											onclick={() => (pulledRoutine = !pulledRoutine)}
											class="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-border bg-secondary px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
										>
											{#if pulledRoutine}
												Undo
											{:else}
												<Plus class="size-3" />
												Pull
											{/if}
										</button>
									</div>
								</div>
							</div>

							<div class="space-y-2 border-t border-border/70 pt-4">
								<p class="text-xs font-medium text-muted-foreground">Evening Triage</p>
								<p class="text-xs leading-5 text-muted-foreground">
									Unfinished items never auto-pollute tomorrow. Explicitly Move, Reschedule, or Skip
									before closing the day.
								</p>
								<div
									class="flex flex-wrap gap-1.5 pt-1 font-mono text-[10px] text-muted-foreground"
								>
									<span class="rounded border border-border px-1.5 py-0.5">A Snap after prev</span>
									<span class="rounded border border-border px-1.5 py-0.5">W Swap slots</span>
									<span class="rounded border border-border px-1.5 py-0.5">D Duration</span>
								</div>
							</div>
						</div>
					</div>
				{:else}
					<!-- Tab 3: Command Palette + MCP Preview -->
					<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
						<!-- Command Palette Replica -->
						<div class="rounded-lg border border-border bg-card/50 lg:col-span-6">
							<div class="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
								<Search class="size-3.5 text-muted-foreground" />
								<span class="text-xs text-foreground">Start timer or jump to route...</span>
								<Kbd.Root class="ml-auto text-[10px]">⌘K</Kbd.Root>
							</div>
							<div class="divide-y divide-border/60 p-1.5">
								{#each [{ label: 'Start / stop timer on selected item', keys: ['S'] }, { label: 'Start 25m Pomodoro countdown', keys: ['C'] }, { label: 'Go to Tomorrow Planner', keys: ['G', 'M'] }, { label: 'Snap block after previous', keys: ['A'] }, { label: 'Undo latest action toast', keys: ['U'] }] as cmd (cmd.label)}
									<div class="flex items-center justify-between px-2.5 py-2 text-xs">
										<span class="text-foreground/90">{cmd.label}</span>
										<span class="flex items-center gap-1">
											{#each cmd.keys as key, idx (key)}
												{#if idx > 0}
													<span class="text-[10px] text-muted-foreground">→</span>
												{/if}
												<Kbd.Root class="text-[10px]">{key}</Kbd.Root>
											{/each}
										</span>
									</div>
								{/each}
							</div>
						</div>

						<!-- Live MCP Server Call Preview -->
						<div
							class="flex flex-col justify-between rounded-lg border border-border bg-card/50 p-4 lg:col-span-6"
						>
							<div class="space-y-3">
								<div class="flex items-center justify-between">
									<span class="inline-flex items-center gap-1.5 font-mono text-xs text-foreground">
										<Terminal class="size-3.5 text-muted-foreground" />
										timetrack-mcp · :3001/mcp
									</span>
									<span
										class="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-500"
									>
										Streamable HTTP
									</span>
								</div>

								<pre
									class="overflow-x-auto rounded-md border border-border/80 bg-background/80 p-3 font-mono text-[11px] leading-5 text-muted-foreground"><code
										>{`// Scoped PAT: ["read", "timer", "plan"]
→ tools/call: get_today_agenda()
← activeDate: "2026-12-12" · pace: "ON_TRACK"
  wakingRemaining: "8h 20m" · freeBuffer: "5h 05m"

→ tools/call: start_timer({
    kind: "ACTIVITY",
    activityId: "act_diem_core",
    pomodoroMinutes: 25
  })
← status: "RUNNING" · focusConflict: false`}</code
									></pre>
							</div>

							<div
								class="mt-3 flex items-center justify-between border-t border-border/70 pt-3 text-xs"
							>
								<span class="text-muted-foreground">8 tools · 3 resources · 2 prompts</span>
								<a
									href="/docs/roadmap"
									class="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
								>
									MCP Docs
									<ArrowRight class="size-3" />
								</a>
							</div>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
