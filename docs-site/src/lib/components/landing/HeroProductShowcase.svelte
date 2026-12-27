<script lang="ts">
	import { onMount } from 'svelte';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import Command from '@lucide/svelte/icons/command';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import X from '@lucide/svelte/icons/x';

	interface ProductView {
		id: string;
		label: string;
		route: string;
		caption: string;
		src: string;
		alt: string;
		icon: typeof LayoutDashboard;
	}

	const VIEWS: readonly ProductView[] = [
		{
			id: 'today',
			label: 'Today',
			route: '/',
			caption:
				'Live execution command center with minute-by-minute waking budget, inline checklists, due-soon todos, Quick Add (C), and 3-mode timers.',
			src: '/screenshots/diem-today.png',
			alt: 'Diem Today command center showing real-time daily budget bar, scheduled agenda, Quick Start activities, and Routine Groups in dark mode',
			icon: LayoutDashboard
		},
		{
			id: 'tomorrow',
			label: 'Tomorrow',
			route: '/tomorrow',
			caption:
				'Evening capacity balancer with Focus Mix telemetry, historical duration calibration, reflow controls, and Planning Inbox triage.',
			src: '/screenshots/diem-tomorrow.png',
			alt: 'Diem Tomorrow planner showing capacity strip, focus mix, scheduled blocks, and Planning Inbox in dark mode',
			icon: Sunrise
		},
		{
			id: 'calendar',
			label: 'Calendar',
			route: '/calendar',
			caption:
				'Interactive weekly time-grid with 15-minute drag-and-drop scheduling, bottom-edge resize, Undo toasts, and Month overview.',
			src: '/screenshots/diem-calendar.png',
			alt: 'Diem Calendar weekly hourly time-grid view in dark mode',
			icon: CalendarDays
		},
		{
			id: 'stats',
			label: 'Statistics',
			route: '/stats',
			caption:
				'Interval-merged wall-clock time separated from multitasked overlap, duration-weighted session focus quality (1–3), and category analytics.',
			src: '/screenshots/diem-stats.png',
			alt: 'Diem Statistics analytics showing wall-clock tracked time, category bar chart, and focus level distribution in dark mode',
			icon: BarChart3
		},
		{
			id: 'command',
			label: 'Command Palette',
			route: '⌘K',
			caption:
				'Fuzzy-searchable Command Palette with route chords, instant System 1 Intent Router commands, and streaming System 2 AI assistance.',
			src: '/screenshots/diem-command-palette.png',
			alt: 'Diem Command Palette opened over Today showing keyboard navigation shortcuts in dark mode',
			icon: Command
		}
	] as const;

	let activeIndex = $state(0);
	let userInteracted = $state(false);
	let lightboxOpen = $state(false);
	let scrollY = $state(0);

	let activeView = $derived(VIEWS[activeIndex]);

	// Subtle scroll-linked perspective settle (5deg -> 0deg over the first 280px of scroll)
	let tiltDeg = $derived(Math.max(0, 4.5 - (scrollY / 280) * 4.5));
	let frameScale = $derived(0.985 + Math.min(1, scrollY / 280) * 0.015);

	function selectTab(index: number) {
		activeIndex = index;
		userInteracted = true;
	}

	onMount(() => {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reduced) return;

		const timer = window.setInterval(() => {
			if (!userInteracted && !lightboxOpen) {
				activeIndex = (activeIndex + 1) % VIEWS.length;
			}
		}, 6500);

		return () => window.clearInterval(timer);
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (lightboxOpen && event.key === 'Escape') {
			lightboxOpen = false;
		}
	}
</script>

<svelte:window bind:scrollY onkeydown={handleWindowKeydown} />

<div class="mx-auto w-full max-w-6xl">
	<!-- Minimal Segmented View Switcher -->
	<div class="mb-4 flex flex-wrap items-center justify-center gap-1.5">
		<div
			role="tablist"
			aria-label="Real Diem application views"
			class="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-border/80 bg-card/65 p-1 backdrop-blur-md"
		>
			{#each VIEWS as view, idx (view.id)}
				{@const Icon = view.icon}
				{@const isSelected = idx === activeIndex}
				<button
					type="button"
					role="tab"
					aria-selected={isSelected}
					onclick={() => selectTab(idx)}
					class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-200 {isSelected
						? 'bg-foreground text-background shadow-xs'
						: 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}"
				>
					<Icon class="size-3.5 shrink-0" />
					<span>{view.label}</span>
				</button>
			{/each}
		</div>
	</div>

	<!-- Perspective-Elevated Real Product Showcase Frame -->
	<div style="perspective: 1800px;">
		<div
			class="group relative overflow-hidden rounded-2xl border border-border/90 bg-card/70 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)] transition-transform duration-300 ease-out"
			style="transform: rotateX({tiltDeg}deg) scale({frameScale}); transform-origin: center top;"
		>
			<!-- Crisp Top Metallic Rim Highlight -->
			<div
				aria-hidden="true"
				class="pointer-events-none absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-foreground/30 to-transparent"
			></div>

			<!-- Subtle Browser / App Window Header -->
			<div
				class="flex h-10 items-center justify-between border-b border-border/80 bg-background/90 px-4"
			>
				<div class="flex items-center gap-2">
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="size-2.5 rounded-full bg-border"></span>
					<span class="ml-2 font-mono text-[11px] text-muted-foreground">
						diem.app{activeView.route.startsWith('/') ? activeView.route : ''}
						{#if !activeView.route.startsWith('/')}
							<span class="ml-1 rounded border border-border px-1 py-0.5 text-[10px]">
								{activeView.route}
							</span>
						{/if}
					</span>
				</div>

				<button
					type="button"
					onclick={() => {
						userInteracted = true;
						lightboxOpen = true;
					}}
					aria-label="Inspect full-resolution screenshot"
					class="inline-flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-border hover:bg-muted/60 hover:text-foreground"
				>
					<Maximize2 class="size-3" />
					<span class="hidden sm:inline">Expand</span>
				</button>
			</div>

			<!-- Crossfading Real Application Screenshots (16:10 native aspect) -->
			<div class="relative aspect-[16/10] w-full overflow-hidden bg-[#0e0e0e]">
				{#each VIEWS as view, idx (view.id)}
					<img
						src={view.src}
						alt={view.alt}
						loading={idx === 0 ? 'eager' : 'lazy'}
						decoding="async"
						class="absolute inset-0 h-full w-full object-cover object-top transition-all duration-500 ease-out {idx ===
						activeIndex
							? 'scale-100 opacity-100'
							: 'pointer-events-none scale-[1.015] opacity-0'}"
					/>
				{/each}
			</div>
		</div>
	</div>

	<!-- Subtle Caption + Slide Indicators -->
	<div class="mt-4 flex flex-col items-center justify-between gap-3 px-1 sm:flex-row">
		<p class="text-center text-xs leading-5 text-muted-foreground sm:text-left">
			<span class="font-medium text-foreground">{activeView.label}</span>
			<span class="mx-1.5 text-border">·</span>
			{activeView.caption}
		</p>

		<div class="flex shrink-0 items-center gap-1.5">
			{#each VIEWS as view, idx (view.id)}
				<button
					type="button"
					onclick={() => selectTab(idx)}
					aria-label="Show {view.label} preview"
					class="h-1.5 rounded-full transition-all duration-300 {idx === activeIndex
						? 'w-6 bg-foreground/85'
						: 'w-1.5 bg-border hover:bg-muted-foreground/60'}"
				></button>
			{/each}
		</div>
	</div>
</div>

<!-- Fullscreen Lightbox for Crisp 1:1 Inspection -->
{#if lightboxOpen}
	<div
		role="dialog"
		aria-modal="true"
		aria-label="{activeView.label} screenshot preview"
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm sm:p-8"
	>
		<button
			type="button"
			aria-label="Close preview backdrop"
			onclick={() => (lightboxOpen = false)}
			class="fixed inset-0 cursor-default"
		></button>

		<div
			class="relative z-10 w-full max-w-6xl overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
		>
			<div class="flex items-center justify-between border-b border-border bg-card/70 px-4 py-2.5">
				<div class="flex items-center gap-2 text-xs">
					<span class="font-semibold text-foreground">{activeView.label}</span>
					<span class="text-muted-foreground">·</span>
					<span class="hidden text-muted-foreground sm:inline">{activeView.caption}</span>
				</div>
				<button
					type="button"
					onclick={() => (lightboxOpen = false)}
					aria-label="Close full-resolution preview"
					class="inline-flex size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground"
				>
					<X class="size-4" />
				</button>
			</div>
			<img
				src={activeView.src}
				alt={activeView.alt}
				class="max-h-[82vh] w-full bg-[#0e0e0e] object-contain"
			/>
		</div>
	</div>
{/if}
