<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import GithubIcon from '#lib/components/shared/GithubIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import HeroHorologyBackdrop from './HeroHorologyBackdrop.svelte';
	import HeroProductShowcase from './HeroProductShowcase.svelte';
	import { SITE } from '#lib/config/site.js';
</script>

<section class="relative overflow-hidden border-b border-border/80">
	<HeroHorologyBackdrop />

	<div
		class="relative mx-auto max-w-7xl px-4 pt-24 pb-20 sm:px-6 sm:pt-28 sm:pb-28 lg:px-8 lg:pt-32"
	>
		<!-- High-Signal Uncluttered Developer Hero Header -->
		<div class="mx-auto max-w-3xl text-center">
			<h1
				class="hero-enter text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-[3.75rem] lg:leading-[1.06]"
			>
				Plan deliberately. Execute live. Own every hour.
			</h1>

			<p
				class="hero-enter mx-auto mt-6 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8"
				style="animation-delay: 90ms;"
			>
				<strong class="font-medium text-foreground">Diem</strong> unifies 3-mode live timers (Stopwatch,
				Countdown &amp; Pomodoro), first-class todos, cyclic routines, drag-and-drop scheduling, and two-tier
				AI + MCP tooling inside one keyboard-first personal workspace.
			</p>

			<!-- Clean Dual CTA Row -->
			<div
				class="hero-enter mt-9 flex flex-wrap items-center justify-center gap-3"
				style="animation-delay: 170ms;"
			>
				<Button size="lg" href="/docs/getting-started" class="gap-2 px-6">
					Get Started
					<ArrowRight class="size-4" />
				</Button>
				<Button
					size="lg"
					variant="outline"
					href={SITE.appUrl}
					target="_blank"
					rel="noreferrer"
					class="gap-2 px-6"
				>
					Open App
					<ArrowUpRight class="size-4 text-muted-foreground" />
				</Button>
				<Button
					size="lg"
					variant="ghost"
					href="#workflow"
					class="text-muted-foreground hover:text-foreground"
				>
					Explore Features
				</Button>
				<Button
					size="lg"
					variant="ghost"
					href={SITE.repoUrl}
					target="_blank"
					rel="noreferrer"
					class="gap-2 text-muted-foreground hover:text-foreground"
				>
					<GithubIcon class="size-4" />
					GitHub
				</Button>
			</div>
		</div>

		<!-- Real Diem Application Screenshot Showcase -->
		<div class="hero-enter mt-14 sm:mt-16" style="animation-delay: 250ms;">
			<HeroProductShowcase />
		</div>
	</div>
</section>
