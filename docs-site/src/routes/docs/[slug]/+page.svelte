<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import DocsSidebar from '#lib/components/docs/DocsSidebar.svelte';
	import DocsToc from '#lib/components/docs/DocsToc.svelte';
	import DocsMobileNav from '#lib/components/docs/DocsMobileNav.svelte';
	import { getDocPage } from '#lib/docs/manifest.js';
	import { SITE } from '#lib/config/site.js';
	import type { PageData } from './$types';

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();

	let resolved = $derived(getDocPage(data.slug));
	let Content = $derived(resolved?.Component ?? null);

	let pageTitle = $derived(`${data.meta.title} — ${SITE.name} Docs`);
	let canonicalUrl = $derived(`${SITE.siteUrl}/docs/${data.slug}`);
	let ogImageUrl = `${SITE.siteUrl}${SITE.ogImage}`;

	/**
	 * Enhances rendered MDsveX documentation content with:
	 * 1. Copyable `#` anchor links on every h2 / h3 heading
	 * 2. Responsive scroll wrappers around markdown tables
	 * 3. Copy buttons on Shiki `<pre>` code blocks
	 */
	function enhanceProse(node: HTMLElement, _slug: string) {
		const attach = () => {
			// 1. Copyable `#` anchor buttons on headings
			const headings = node.querySelectorAll<HTMLHeadingElement>('h2[id], h3[id]');
			for (const heading of headings) {
				if (heading.dataset.anchorEnhanced === 'true') continue;
				heading.dataset.anchorEnhanced = 'true';
				heading.classList.add('group');

				const id = heading.id;
				const anchor = document.createElement('button');
				anchor.type = 'button';
				anchor.textContent = '#';
				anchor.setAttribute('aria-label', `Copy link to ${heading.textContent?.trim() ?? id}`);
				anchor.title = 'Copy section link';
				anchor.className =
					'ml-2 inline-flex items-center rounded px-1 font-mono text-sm font-normal text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:text-foreground align-middle';

				let resetTimer: ReturnType<typeof setTimeout> | null = null;
				anchor.addEventListener('click', async () => {
					const url = `${window.location.origin}${window.location.pathname}#${id}`;
					window.history.replaceState(null, '', `#${id}`);
					try {
						await navigator.clipboard.writeText(url);
						anchor.textContent = 'copied';
						anchor.classList.add('text-[11px]', 'text-emerald-400', 'opacity-100');
						if (resetTimer) clearTimeout(resetTimer);
						resetTimer = setTimeout(() => {
							anchor.textContent = '#';
							anchor.classList.remove('text-[11px]', 'text-emerald-400', 'opacity-100');
						}, 1400);
					} catch {
						// ignore clipboard failure
					}
				});

				heading.appendChild(anchor);
			}

			// 2. Wrap wide markdown tables in a responsive scroll container
			const tables = node.querySelectorAll('table');
			for (const table of tables) {
				if (table.parentElement?.dataset.tableWrapper === 'true') continue;
				const wrapper = document.createElement('div');
				wrapper.dataset.tableWrapper = 'true';
				wrapper.className = 'my-6 overflow-x-auto rounded-lg border border-border bg-card/25';
				table.classList.add('!my-0');
				table.parentNode?.insertBefore(wrapper, table);
				wrapper.appendChild(table);
			}

			// 3. Copy buttons on Shiki code blocks
			const blocks = node.querySelectorAll('pre');
			for (const pre of blocks) {
				if (pre.dataset.copyEnhanced === 'true') continue;
				pre.dataset.copyEnhanced = 'true';
				pre.classList.add('relative', 'group');

				const btn = document.createElement('button');
				btn.type = 'button';
				btn.textContent = 'Copy';
				btn.setAttribute('aria-label', 'Copy code block');
				btn.className =
					'absolute top-2.5 right-2.5 rounded border border-border bg-background/90 px-2 py-1 font-mono text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:text-foreground';

				let resetTimer: ReturnType<typeof setTimeout> | null = null;
				btn.addEventListener('click', async () => {
					const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
					try {
						await navigator.clipboard.writeText(code.trimEnd());
						btn.textContent = 'Copied';
						if (resetTimer) clearTimeout(resetTimer);
						resetTimer = setTimeout(() => {
							btn.textContent = 'Copy';
						}, 1600);
					} catch {
						btn.textContent = 'Copy';
					}
				});

				pre.appendChild(btn);
			}
		};

		attach();
		return {
			update() {
				attach();
			}
		};
	}
</script>

<svelte:head>
	<title>{pageTitle}</title>
	<meta name="description" content={data.meta.description} />
	<link rel="canonical" href={canonicalUrl} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content={SITE.name} />
	<meta property="og:title" content={pageTitle} />
	<meta property="og:description" content={data.meta.description} />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:image" content={ogImageUrl} />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={pageTitle} />
	<meta name="twitter:description" content={data.meta.description} />
	<meta name="twitter:image" content={ogImageUrl} />
</svelte:head>

<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
	<DocsMobileNav current={data.meta} toc={data.toc} />

	<div class="flex gap-8 lg:gap-10">
		<DocsSidebar />

		<article class="min-w-0 flex-1 py-6 pb-20 lg:py-10">
			<!-- Breadcrumb + Meta -->
			<div class="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
				<a href="/docs/getting-started" class="transition-colors hover:text-foreground">Docs</a>
				<span>/</span>
				<span>{data.meta.section}</span>
				<span>·</span>
				<span class="inline-flex items-center gap-1 tabular-nums">
					<Clock class="size-3" />
					{data.meta.readTime} read
				</span>
			</div>

			<!-- Page Header -->
			<header class="border-b border-border pb-6">
				<h1 class="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
					{data.meta.title}
				</h1>
				<p class="mt-3 text-base leading-7 text-muted-foreground">
					{data.meta.description}
				</p>
			</header>

			<!-- MDsveX Rendered Content -->
			{#if Content}
				<div class="docs-prose pt-4" use:enhanceProse={data.slug}>
					<Content />
				</div>
			{/if}

			<!-- Repository Reference Strip -->
			<div
				class="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-5 text-xs text-muted-foreground"
			>
				<span>
					Source of truth: <code class="font-mono text-foreground">{SITE.repoName}/docs</code>
				</span>
				<a
					href={SITE.repoUrl}
					target="_blank"
					rel="noreferrer"
					class="inline-flex items-center gap-1 transition-colors hover:text-foreground"
				>
					View repository on GitHub
					<ArrowUpRight class="size-3.5" />
				</a>
			</div>

			<!-- Prev / Next Pagination -->
			<nav aria-label="Documentation pagination" class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
				{#if data.prev}
					<a
						href="/docs/{data.prev.slug}"
						class="group flex flex-col items-start rounded-lg border border-border bg-card/30 p-4 transition-colors hover:border-foreground/30 hover:bg-card/60"
					>
						<span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
							<ChevronLeft class="size-3.5 transition-transform group-hover:-translate-x-0.5" />
							Previous
						</span>
						<span class="mt-1 text-sm font-medium text-foreground">{data.prev.title}</span>
					</a>
				{:else}
					<div></div>
				{/if}

				{#if data.next}
					<a
						href="/docs/{data.next.slug}"
						class="group flex flex-col items-end rounded-lg border border-border bg-card/30 p-4 text-right transition-colors hover:border-foreground/30 hover:bg-card/60"
					>
						<span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
							Next
							<ChevronRight class="size-3.5 transition-transform group-hover:translate-x-0.5" />
						</span>
						<span class="mt-1 text-sm font-medium text-foreground">{data.next.title}</span>
					</a>
				{/if}
			</nav>
		</article>

		<DocsToc items={data.toc} slug={data.slug} />
	</div>
</div>
