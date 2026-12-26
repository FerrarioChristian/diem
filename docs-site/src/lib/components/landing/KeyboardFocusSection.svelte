<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Timer from '@lucide/svelte/icons/timer';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import ScreenshotLightbox from '#lib/components/shared/ScreenshotLightbox.svelte';
	import { reveal } from '#lib/actions/reveal.js';

	const FOCUS_TIERS = [
		{
			code: 'HIGH',
			label: 'Deep Focus',
			dot: 'bg-rose-500',
			rule: 'Exclusive — conflicts with any concurrent session',
			example: 'Architecture, complex coding, technical writing'
		},
		{
			code: 'MEDIUM',
			label: 'Medium Focus',
			dot: 'bg-amber-500',
			rule: 'Compatible with No Brain only; conflicts with Medium / Deep',
			example: 'Code reviews, planning, documentation'
		},
		{
			code: 'LOW',
			label: 'No Brain',
			dot: 'bg-emerald-500',
			rule: 'Compatible with Low or Medium concurrent sessions',
			example: 'House chores, stretching, passive audio, errands'
		}
	] as const;

	const SHORTCUT_ROWS = [
		{ keys: ['⌘', 'K'], desc: 'Fuzzy Command Palette, System 1 Intent Router & AI Assistant' },
		{
			keys: ['G', 'T'],
			chord: true,
			desc: 'Jump to Today · G → M Tomorrow · G → C Calendar · G → S Stats'
		},
		{ keys: ['J', 'K'], sep: '/', desc: 'Vim list navigation · g g first · Shift+G last' },
		{
			keys: ['S', 'Space'],
			sep: '/',
			desc: 'Open unified 3-mode TimerDialog (Stopwatch, Countdown, Pomodoro)'
		},
		{ keys: ['C'], desc: 'Quick Add on Today, Tomorrow, Calendar, or any catalog page' },
		{ keys: ['X'], desc: 'Complete or toggle selected item with optimistic triage' },
		{ keys: ['A', 'W'], sep: '·', desc: 'Snap after previous (A) · Swap slots inline (W)' },
		{ keys: ['/'], desc: 'Focus fuzzy search across agendas, catalogs, and pickers' },
		{ keys: ['U'], desc: 'Global undo for latest reversible action toast' }
	] as const;
</script>

<section id="keyboard" class="scroll-mt-16 border-b border-border/80 py-20 sm:py-28">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div use:reveal class="flex flex-col justify-between gap-4 md:flex-row md:items-end">
			<div class="max-w-2xl">
				<p class="font-mono text-xs tracking-wider text-muted-foreground uppercase">
					Keyboard-First &amp; Built for Focus
				</p>
				<h2 class="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
					Cognitive load guards and mouse-optional speed.
				</h2>
				<p class="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">
					Every shortcut is declared once in
					<code class="font-mono text-xs text-foreground">SHORTCUT_DEFS</code>, and every active
					timer respects explicit focus-compatibility rules.
				</p>
			</div>

			<a
				href="/docs/keyboard-shortcuts"
				class="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
			>
				Full Shortcut Reference
				<ArrowRight class="size-3.5" />
			</a>
		</div>

		<div class="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-12">
			<!-- Left: Focus Levels & Timer / Pomodoro Flow -->
			<div
				use:reveal={{ delay: 60 }}
				class="flex flex-col justify-between rounded-2xl border border-border bg-card/35 p-6 sm:p-7 lg:col-span-5"
			>
				<div>
					<div class="flex items-center gap-2 text-sm font-semibold text-foreground">
						<Timer class="size-4 text-muted-foreground" />
						Focus Levels &amp; Concurrent Tracking
					</div>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Diem allows tracking multiple different activities simultaneously when it makes
						cognitive sense — and intercepts focus collisions before multitasking derails deep work.
					</p>

					<div class="mt-5 divide-y divide-border/70 border-y border-border/70">
						{#each FOCUS_TIERS as tier (tier.code)}
							<div class="py-3.5">
								<div class="flex items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										<span class="size-2.5 rounded-full {tier.dot}"></span>
										<span class="text-sm font-medium text-foreground">{tier.label}</span>
									</div>
									<span class="font-mono text-[11px] text-muted-foreground">{tier.code}</span>
								</div>
								<p class="mt-1 text-xs text-foreground/85">{tier.rule}</p>
								<p class="mt-0.5 text-xs text-muted-foreground">{tier.example}</p>
							</div>
						{/each}
					</div>
				</div>

				<div class="mt-5 rounded-xl border border-border/80 bg-background/70 p-4">
					<p class="font-mono text-[11px] text-foreground">
						Unified 3-Mode Timer &amp; Forgotten-Timer Guard
					</p>
					<p class="mt-1 text-xs leading-5 text-muted-foreground">
						Activities, Todos, Plan Items, and Routines share one
						<code class="font-mono text-[11px] text-foreground">TimerDialog</code> supporting Stopwatch,
						Countdown, and continuous Pomodoro cycles with Web Audio chimes, browser notifications, tab-title
						mirroring, and an &gt;8h forgotten-timer safeguard.
					</p>
				</div>
			</div>

			<!-- Right: Real Command Palette Visual + Centralized Keyboard Architecture -->
			<div
				use:reveal={{ delay: 140 }}
				class="overflow-hidden rounded-2xl border border-border bg-card/35 lg:col-span-7"
			>
				<!-- Real Command Palette Screenshot Crop -->
				<div
					class="relative aspect-[21/9] w-full overflow-hidden border-b border-border/80 bg-[#0e0e0e]"
				>
					<img
						src="/screenshots/diem-command-palette.png"
						alt="Real Diem Command Palette modal triggered with Mod+K"
						loading="lazy"
						decoding="async"
						class="h-full w-full object-cover object-center"
					/>
					<ScreenshotLightbox
						src="/screenshots/diem-command-palette.png"
						alt="Real Diem Command Palette modal triggered with Mod+K"
						caption="Command Palette — Mod+K quick actions, route jumps & activity search"
					/>
					<div
						aria-hidden="true"
						class="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-card/95 to-transparent"
					></div>
				</div>

				<div class="p-6 sm:p-7">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2 text-sm font-semibold text-foreground">
							<Keyboard class="size-4 text-muted-foreground" />
							Linear-Style Actions &amp; Vim Navigation
						</div>
						<span class="font-mono text-[11px] text-muted-foreground">
							modal &gt; selection &gt; page &gt; global
						</span>
					</div>

					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Built on <code class="font-mono text-xs text-foreground">@tanstack/svelte-hotkeys</code>
						and unified <code class="font-mono text-xs text-foreground">fuse.js</code> fuzzy search,
						with full keyboard continuation inside dialogs (<Kbd.Root class="text-[10px]">
							H
						</Kbd.Root>/<Kbd.Root class="text-[10px]">L</Kbd.Root>,
						<Kbd.Root class="text-[10px]">Space</Kbd.Root>,
						<Kbd.Root class="text-[10px]">⌘↵</Kbd.Root>, <Kbd.Root class="text-[10px]">
							Esc
						</Kbd.Root>) and automatic input/IME guards.
					</p>

					<div class="mt-5 divide-y divide-border/70 border-t border-border/70">
						{#each SHORTCUT_ROWS as row (row.desc)}
							<div
								class="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
							>
								<span class="text-xs text-muted-foreground sm:text-[13px]">{row.desc}</span>
								<div class="flex shrink-0 items-center gap-1">
									{#each row.keys as key, i (key)}
										{#if i > 0}
											<span class="text-[10px] text-muted-foreground">
												{'chord' in row && row.chord ? '→' : 'sep' in row ? row.sep : '+'}
											</span>
										{/if}
										<Kbd.Root class="min-w-6 justify-center text-[11px]">{key}</Kbd.Root>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>
	</div>
</section>
