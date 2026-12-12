<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Terminal from '@lucide/svelte/icons/terminal';
	import GithubIcon from '#lib/components/shared/GithubIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import HeroWorkspacePreview from './HeroWorkspacePreview.svelte';
	import { SITE } from '#lib/config/site.js';
</script>

<section class="relative overflow-hidden border-b border-border/80">
	<!-- Subtle Architectural Neutral Grid (Docker-style structure, zero blue wash) -->
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,#000_60%,transparent_100%)] bg-[size:48px_48px] opacity-35"
	></div>

	<div
		class="relative mx-auto max-w-7xl px-4 pt-14 pb-20 sm:px-6 sm:pt-20 sm:pb-24 lg:px-8 lg:pt-24"
	>
		<!-- Centered High-Impact Developer Hero Header -->
		<div class="mx-auto max-w-3xl text-center">
			<div class="mb-6 flex items-center justify-center">
				<Badge
					variant="outline"
					class="h-auto max-w-full flex-wrap justify-center gap-2 rounded-full border-border bg-card/80 px-3 py-1 text-center font-mono text-[11px] font-normal whitespace-normal text-muted-foreground"
				>
					<span class="size-1.5 shrink-0 rounded-full bg-emerald-500"></span>
					<span>Self-Hosted · SvelteKit 3 · Bun · PostgreSQL 17 · MCP</span>
				</Badge>
			</div>

			<h1
				class="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]"
			>
				Plan deliberately. Execute live. Own every hour.
			</h1>

			<p
				class="mx-auto mt-5 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8"
			>
				<strong class="font-medium text-foreground">Diem</strong> unifies live time tracking, Pomodoro
				blocks, cyclic routines, evening capacity planning, and MCP agent tooling inside one keyboard-first
				personal workspace.
			</p>

			<!-- Dual CTA Row -->
			<div class="mt-8 flex flex-wrap items-center justify-center gap-3">
				<Button size="lg" href="/docs/getting-started" class="gap-2 px-5">
					Get Started
					<ArrowRight class="size-4" />
				</Button>
				<Button size="lg" variant="outline" href="#workflow" class="px-5">Explore Features</Button>
				<Button
					size="lg"
					variant="ghost"
					href={SITE.repoUrl}
					target="_blank"
					rel="noreferrer"
					class="gap-2 text-muted-foreground hover:text-foreground"
				>
					<GithubIcon class="size-4" />
					View on GitHub
				</Button>
			</div>

			<!-- Quick Telemetry / Architecture Strip -->
			<div
				class="mx-auto mt-8 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground tabular-nums"
			>
				<span
					class="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-card/50 px-2.5 py-1 font-mono text-[11px] text-foreground/90"
				>
					<Terminal class="size-3 text-muted-foreground" />
					docker compose up -d
				</span>
				<span class="rounded-md border border-border/60 bg-card/30 px-2.5 py-1 text-[11px]">
					4 Unified Entities
				</span>
				<span class="rounded-md border border-border/60 bg-card/30 px-2.5 py-1 text-[11px]">
					40+ Shortcuts
				</span>
				<span class="rounded-md border border-border/60 bg-card/30 px-2.5 py-1 text-[11px]">
					Overnight Day Cycle
				</span>
				<span class="rounded-md border border-border/60 bg-card/30 px-2.5 py-1 text-[11px]">
					5 Locales
				</span>
			</div>
		</div>

		<!-- Interactive Product Workspace Preview -->
		<div class="mt-12 sm:mt-14">
			<HeroWorkspacePreview />
		</div>
	</div>
</section>
