<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import { SITE } from '#lib/config/site.js';
	import { DOC_PAGES } from '#lib/docs/manifest.js';
</script>

<footer class="border-t border-border/80 bg-background">
	<div class="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
		<div class="grid grid-cols-1 gap-10 md:grid-cols-12">
			<div class="space-y-4 md:col-span-5">
				<a href="/" class="inline-flex items-center gap-2.5 text-foreground">
					<span
						class="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"
					>
						<DiemLogo class="size-4.5" />
					</span>
					<span class="text-sm font-semibold tracking-tight">{SITE.name}</span>
				</a>
				<p class="max-w-sm text-sm leading-6 text-muted-foreground">
					{SITE.description}
				</p>
				<p class="font-mono text-xs text-muted-foreground/80">
					SvelteKit · Svelte 5 · Bun · PostgreSQL 17 · Drizzle · MCP
				</p>
			</div>

			<div class="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
				<div class="space-y-3">
					<p class="text-xs font-semibold tracking-wider text-foreground uppercase">
						Documentation
					</p>
					<ul class="space-y-2 text-sm">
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

				<div class="space-y-3">
					<p class="text-xs font-semibold tracking-wider text-foreground uppercase">Product</p>
					<ul class="space-y-2 text-sm">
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
								Tech Stack &amp; AI/MCP
							</a>
						</li>
					</ul>
				</div>

				<div class="space-y-3">
					<p class="text-xs font-semibold tracking-wider text-foreground uppercase">Repository</p>
					<ul class="space-y-2 text-sm">
						<li>
							<a
								href={SITE.repoUrl}
								target="_blank"
								rel="noreferrer"
								class="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
							>
								GitHub ({SITE.repoName})
								<ArrowUpRight class="size-3.5" />
							</a>
						</li>
						<li>
							<a
								href="/docs/architecture#self-hosting-with-docker-compose"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								Docker Self-Hosting
							</a>
						</li>
						<li>
							<a
								href="/docs/roadmap#shipped-timetrack-mcp-server"
								class="text-muted-foreground transition-colors hover:text-foreground"
							>
								MCP Server Reference
							</a>
						</li>
					</ul>
				</div>
			</div>
		</div>

		<div
			class="mt-12 flex flex-col items-start justify-between gap-3 border-t border-border/70 pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center"
		>
			<p>
				{SITE.name} ({SITE.repoName}) — Self-hosted personal productivity &amp; time-tracking
				workspace.
			</p>
			<p class="font-mono text-[11px]">Built with SvelteKit 3 + MDsveX + Tailwind CSS v4</p>
		</div>
	</div>
</footer>
