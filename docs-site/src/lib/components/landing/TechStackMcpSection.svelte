<script lang="ts">
	import { onMount } from 'svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Cpu from '@lucide/svelte/icons/cpu';
	import Database from '@lucide/svelte/icons/database';
	import Globe from '@lucide/svelte/icons/globe';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Terminal from '@lucide/svelte/icons/terminal';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import GithubIcon from '#lib/components/shared/GithubIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { reveal, parallax } from '#lib/actions/reveal.js';
	import { SITE } from '#lib/config/site.js';

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | null = null;

	const QUICK_CMD =
		'git clone https://github.com/FerrarioChristian/diem.git && cd diem && cp .env.example .env && docker compose up -d --build';

	async function copyCommand() {
		try {
			await navigator.clipboard.writeText(QUICK_CMD);
			copied = true;
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => {
				copied = false;
			}, 1800);
		} catch {
			copied = false;
		}
	}

	onMount(() => {
		return () => {
			if (timer) clearTimeout(timer);
		};
	});

	const STACK_ITEMS = [
		{
			icon: Cpu,
			title: 'SvelteKit 3 + Svelte 5 Runes',
			desc: 'Strict Runes mode, #lib/* subpath aliases, separated domain/, ui/, client/, and stores/ layers with zero server leaks.'
		},
		{
			icon: Terminal,
			title: 'Bun Runtime & Multi-Tier Tests',
			desc: 'Fast installs, native TypeScript, millisecond pure-domain unit tests, plus isolated Postgres and MCP integration suites.'
		},
		{
			icon: Database,
			title: 'PostgreSQL 17 + Drizzle ORM',
			desc: 'Unified active_timers table, CHECK constraints, non-destructive SQL migrations (0000–0013) applied automatically on boot.'
		},
		{
			icon: ShieldCheck,
			title: 'Multi-Tenant Anti-IDOR Security',
			desc: 'Salted scrypt passwords, session revocation on password change, non-root Docker runtime, and strict userId ownership checks.'
		},
		{
			icon: Globe,
			title: 'Paraglide JS (5 Locales)',
			desc: 'Compile-time type-safe UI and localized error feedback in English, Italian, French, German, and Spanish.'
		}
	] as const;

	const AI_LAYERS = [
		{
			layer: 'MCP + Eval',
			title: 'Hardened MCP Server & Multi-Runner Eval Lab',
			status: 'Live',
			detail:
				'stdio & Streamable HTTP (:3001/mcp, Docker --profile mcp) with rate limiting, timeouts, redacted JSONL audit logs, 14 scoped tools, 3 resources, 2 prompts, and a 35-case multi-runner benchmark suite.'
		},
		{
			layer: 'System 1',
			title: 'Form Assist & Mod+K Intent Router',
			status: 'Live',
			detail:
				'Single-pass gemini-decision-2 classification (~200 ms, 0 output tokens) for dialog auto-fill and confidence-gated start/stop timer routing directly via native UI flows.'
		},
		{
			layer: 'System 2',
			title: 'In-App AI Assistant & W3C OTLP Tracing',
			status: 'Live',
			detail:
				'Streaming tool-calling sheet over HTTP MCP (local llama.cpp or hosted BYOK), AES-256-GCM encrypted credentials, SSRF URL guard, and Arize Phoenix / OTLP distributed traces.'
		},
		{
			layer: 'Layer A + Next',
			title: 'Duration Calibration Live · Day Architect Next',
			status: 'Roadmap',
			detail:
				'90-day statistical duration calibration is already live across Activities, Routines & Quick Add; next up are backlog batch triage, Preview → Approve day planning, and external MCP ingestion.'
		}
	] as const;
</script>

<section id="stack" class="scroll-mt-16 py-20 sm:py-28">
	<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
		<div class="grid grid-cols-1 gap-12 lg:grid-cols-12">
			<!-- Left Column: Modern Self-Hosted Stack -->
			<div use:reveal={{ delay: 40 }} class="lg:col-span-5">
				<p class="font-mono text-xs tracking-wider text-muted-foreground uppercase">
					Architecture &amp; Stack
				</p>
				<h2 class="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
					Self-hosted, strongly typed, built to last.
				</h2>
				<p class="mt-3 text-sm leading-6 text-muted-foreground">
					Designed to run cleanly on a single homelab node behind Nginx HTTPS with full data
					ownership and predictable migrations.
				</p>

				<div class="mt-8 space-y-5">
					{#each STACK_ITEMS as item (item.title)}
						{@const Icon = item.icon}
						<div class="flex items-start gap-3.5">
							<span
								class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground"
							>
								<Icon class="size-4" />
							</span>
							<div>
								<h3 class="text-sm font-semibold text-foreground">{item.title}</h3>
								<p class="mt-1 text-xs leading-5 text-muted-foreground">{item.desc}</p>
							</div>
						</div>
					{/each}
				</div>

				<div class="mt-8">
					<a
						href="/docs/architecture"
						class="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
					>
						Architecture &amp; Self-Hosting Guide
						<ArrowRight class="size-3.5" />
					</a>
				</div>
			</div>

			<!-- Right Column: MCP Ready & 4-Layer AI Roadmap with Bespoke Optical Aperture Artwork -->
			<div use:reveal={{ delay: 120 }} class="lg:col-span-7">
				<div class="overflow-hidden rounded-2xl border border-border bg-[#0d0d0d]">
					<!-- Bespoke Optical Aperture & Radial Routing Artwork -->
					<div class="relative aspect-[16/8] w-full overflow-hidden">
						<img
							use:parallax={18}
							src="/art/abstract-protocol.jpg"
							alt="Precision-machined brushed dark titanium circular optical aperture and radial routing monolith representing Diem's AI and MCP architecture"
							loading="lazy"
							decoding="async"
							class="h-full w-full object-cover object-center"
						/>
						<div
							aria-hidden="true"
							class="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0d0d0d] via-[#0d0d0d]/70 to-transparent"
						></div>
					</div>

					<div class="p-6 pt-2 sm:p-7 sm:pt-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div>
								<p class="font-mono text-xs tracking-wider text-neutral-400 uppercase">
									AI &amp; MCP Ready
								</p>
								<h3 class="mt-1 text-xl font-semibold tracking-tight text-neutral-100">
									Right-sized intelligence, starting with real MCP tools.
								</h3>
							</div>
							<Badge
								variant="outline"
								class="border-white/15 bg-white/5 font-mono text-[11px] text-neutral-300"
							>
								@modelcontextprotocol/server
							</Badge>
						</div>

						<p class="mt-3 text-sm leading-6 text-neutral-400">
							Instead of routing every action to a slow generative LLM, Diem layers deterministic
							statistics, single-pass Decision Models, selective System 2 reasoning, and an open MCP
							interface usable today from Antigravity, Claude Desktop, or Cursor.
						</p>

						<div class="mt-6 space-y-3">
							{#each AI_LAYERS as item (item.title)}
								<div class="rounded-xl border border-white/10 bg-white/[0.02] p-4">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<div class="flex items-center gap-2">
											<span class="font-mono text-[11px] font-medium text-neutral-400">
												{item.layer}
											</span>
											<span class="text-sm font-semibold text-neutral-100">{item.title}</span>
										</div>
										<span
											class="rounded border px-1.5 py-0.5 font-mono text-[10px] {item.status ===
											'Live'
												? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
												: 'border-white/15 bg-white/5 text-neutral-400'}"
										>
											{item.status}
										</span>
									</div>
									<p class="mt-1.5 text-xs leading-5 text-neutral-400">{item.detail}</p>
								</div>
							{/each}
						</div>

						<div
							class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5"
						>
							<a
								href="/docs/ai-assistant"
								class="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-100 underline decoration-white/25 underline-offset-4 transition-colors hover:decoration-neutral-100"
							>
								AI Assistant &amp; Form Assist
								<ArrowRight class="size-3.5" />
							</a>
							<a
								href="/docs/mcp-server"
								class="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-100 underline decoration-white/25 underline-offset-4 transition-colors hover:decoration-neutral-100"
							>
								MCP Server Guide
								<ArrowRight class="size-3.5" />
							</a>
						</div>
					</div>
				</div>
			</div>
		</div>

		<!-- Bottom Quick-Start Developer Band -->
		<div
			use:reveal={{ delay: 60 }}
			class="relative mt-16 overflow-hidden rounded-2xl border border-border bg-card/45 p-6 sm:p-10"
		>
			<div
				aria-hidden="true"
				class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foreground/25 to-transparent"
			></div>

			<div class="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
				<div class="lg:col-span-6">
					<h2 class="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
						Launch your private Diem workspace in under two minutes.
					</h2>
					<p class="mt-2 text-sm leading-6 text-muted-foreground">
						Run locally with Bun or deploy the full PostgreSQL 17 + SvelteKit stack with Docker
						Compose. Includes an idempotent demo workspace (<code
							class="font-mono text-xs text-foreground"
						>
							demo / demo1234
						</code>).
					</p>
					<div class="mt-5 flex flex-wrap items-center gap-3">
						<Button href="/docs/getting-started" class="gap-2">
							Read Getting Started
							<ArrowRight class="size-4" />
						</Button>
						<Button
							variant="outline"
							href={SITE.repoUrl}
							target="_blank"
							rel="noreferrer"
							class="gap-2"
						>
							<GithubIcon class="size-4" />
							GitHub Repository
						</Button>
					</div>
				</div>

				<div class="lg:col-span-6">
					<div class="overflow-hidden rounded-xl border border-border bg-background">
						<div
							class="flex items-center justify-between border-b border-border/80 bg-card/50 px-3.5 py-2"
						>
							<span class="font-mono text-[11px] text-muted-foreground">
								Quick self-host (Docker Compose)
							</span>
							<button
								type="button"
								onclick={copyCommand}
								class="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground"
							>
								{#if copied}
									<Check class="size-3 text-emerald-500" />
									Copied
								{:else}
									<Copy class="size-3" />
									Copy
								{/if}
							</button>
						</div>
						<pre class="overflow-x-auto p-4 font-mono text-xs leading-6 text-foreground/90"><code
								>{`git clone https://github.com/FerrarioChristian/diem.git
cd diem
cp .env.example .env
docker compose up -d --build`}</code
							></pre>
					</div>
				</div>
			</div>
		</div>
	</div>
</section>
