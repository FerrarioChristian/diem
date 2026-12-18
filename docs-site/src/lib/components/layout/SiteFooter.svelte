<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import GithubIcon from '#lib/components/shared/GithubIcon.svelte';
	import { SITE } from '#lib/config/site.js';
	import { DOC_PAGES } from '#lib/docs/manifest.js';
</script>

<footer class="relative overflow-hidden border-t border-border/80 bg-background">
	<!-- Crisp Top Specular Hairline + Subtle Monochrome Ambient Glow -->
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foreground/25 to-transparent"
	></div>
	<div
		aria-hidden="true"
		class="pointer-events-none absolute -top-24 left-1/2 h-48 w-[640px] -translate-x-1/2 rounded-full opacity-40 blur-3xl dark:opacity-100"
		style="background: radial-gradient(ellipse at center, oklch(0.9 0 0 / 0.06) 0%, transparent 72%);"
	></div>

	<div class="relative mx-auto max-w-7xl px-4 pt-16 pb-8 sm:px-6 lg:px-8 lg:pt-20">
		<div class="grid grid-cols-1 gap-12 md:grid-cols-12">
			<!-- Left Brand Column -->
			<div class="flex flex-col justify-between space-y-6 md:col-span-5">
				<div class="space-y-4">
					<a href="/" class="inline-flex items-center gap-2.5 text-foreground">
						<span
							class="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs"
						>
							<DiemLogo class="size-4.5" />
						</span>
						<span class="flex flex-col leading-none">
							<span class="text-[15px] font-semibold tracking-tight">{SITE.name}</span>
							<span class="mt-0.5 text-[11px] text-muted-foreground">{SITE.subtitle}</span>
						</span>
					</a>

					<p class="max-w-sm text-sm leading-6 text-muted-foreground">
						{SITE.description}
					</p>

					<!-- Direct Interactive Links -->
					<div class="flex flex-wrap items-center gap-2.5 pt-1">
						<a
							href="/docs/getting-started"
							class="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
						>
							Documentation
							<ArrowRight class="size-3" />
						</a>
						<a
							href={SITE.repoUrl}
							target="_blank"
							rel="noreferrer"
							class="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/80 bg-transparent px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
						>
							<GithubIcon class="size-3.5" />
							{SITE.repoName}
							<ArrowUpRight class="size-3" />
						</a>
					</div>
				</div>

				<p class="font-mono text-[11px] text-muted-foreground/80">
					SvelteKit · Svelte 5 · Bun · PostgreSQL 17 · Drizzle · MCP
				</p>
			</div>

			<!-- Right Structured Navigation Columns -->
			<div class="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
				<div class="space-y-3.5">
					<p class="font-mono text-[11px] font-medium tracking-wider text-foreground uppercase">
						Documentation
					</p>
					<ul class="space-y-2.5 text-sm">
						{#each DOC_PAGES as doc (doc.slug)}
							<li>
								<a
									href="/docs/{doc.slug}"
									class="text-muted-foreground transition-colors hover:text-foreground"
								>
									{doc.shortTitle}
								</a>
							</li>
						{/each}
					</ul>
				</div>

				<div class="space-y-3.5">
					<p class="font-mono text-[11px] font-medium tracking-wider text-foreground uppercase">
						Product
					</p>
					<ul class="space-y-2.5 text-sm">
						<li>
							<a
								href="/#workflow"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Core Workflow
							</a>
						</li>
						<li>
							<a
								href="/#concepts"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Unified Data Model
							</a>
						</li>
						<li>
							<a
								href="/#keyboard"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Keyboard &amp; Focus
							</a>
						</li>
						<li>
							<a
								href="/#stack"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Stack &amp; AI/MCP
							</a>
						</li>
					</ul>
				</div>

				<div class="space-y-3.5">
					<p class="font-mono text-[11px] font-medium tracking-wider text-foreground uppercase">
						Resources
					</p>
					<ul class="space-y-2.5 text-sm">
						<li>
							<a
								href="/docs/getting-started#quick-full-stack-preview-docker-compose"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Docker Quickstart
							</a>
						</li>
						<li>
							<a
								href="/docs/architecture#self-hosting-with-docker-compose"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Self-Hosting Guide
							</a>
						</li>
						<li>
							<a
								href={SITE.appUrl}
								target="_blank"
								rel="noreferrer"
								class="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
							>
								Open Diem App
								<ArrowUpRight class="size-3.5" />
							</a>
						</li>
						<li>
							<a
								href="/docs/mcp-server"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								MCP Server Reference
							</a>
						</li>
						<li>
							<a
								href={SITE.repoUrl}
								target="_blank"
								rel="noreferrer"
								class="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
							>
								Source on GitHub
								<ArrowUpRight class="size-3.5" />
							</a>
						</li>
					</ul>
				</div>
			</div>
		</div>

		<!-- Bottom Meta Strip -->
		<div
			class="mt-14 flex flex-col items-start justify-between gap-3 border-t border-border/70 pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center"
		>
			<p>
				{SITE.name} ({SITE.repoName}) — Self-hosted personal productivity &amp; time-tracking
				workspace.
			</p>
			<p class="font-mono text-[11px]">Built with SvelteKit 3 + MDsveX + Tailwind CSS v4</p>
		</div>

		<!-- Subtle Architectural Monochrome Display Wordmark -->
		<div
			aria-hidden="true"
			class="pointer-events-none mt-8 overflow-hidden text-center select-none"
		>
			<p
				class="bg-gradient-to-b from-foreground/[0.08] via-foreground/[0.035] to-transparent bg-clip-text text-[clamp(4.5rem,16vw,12rem)] leading-[0.82] font-semibold tracking-[-0.06em] text-transparent"
			>
				DIEM
			</p>
		</div>
	</div>
</footer>
