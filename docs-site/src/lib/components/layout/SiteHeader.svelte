<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { toggleMode } from 'mode-watcher';
	import Search from '@lucide/svelte/icons/search';
	import Sun from '@lucide/svelte/icons/sun';
	import Moon from '@lucide/svelte/icons/moon';
	import Menu from '@lucide/svelte/icons/menu';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import GithubIcon from '#lib/components/shared/GithubIcon.svelte';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { SITE, TOP_NAV_LINKS } from '#lib/config/site.js';
	import { DOC_SECTIONS } from '#lib/docs/manifest.js';

	interface Props {
		onOpenSearch: () => void;
	}

	let { onOpenSearch }: Props = $props();

	let mobileMenuOpen = $state(false);
	let isMac = $state(true);

	onMount(() => {
		isMac = /Mac|iPhone|iPod|iPad/i.test(navigator.platform || navigator.userAgent);
	});

	let pathname = $derived(page.url.pathname);
	let isDocsRoute = $derived(pathname.startsWith('/docs'));

	function isNavActive(href: string): boolean {
		if (href.startsWith('/docs')) return isDocsRoute;
		return false;
	}
</script>

<header
	class="sticky top-0 z-40 h-14 w-full border-b border-border/80 bg-background/85 backdrop-blur-md"
>
	<div
		class="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"
	>
		<div class="flex items-center gap-6">
			<a
				href="/"
				class="group flex items-center gap-2.5 text-foreground focus-visible:outline-none"
			>
				<span
					class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-transform group-hover:scale-[1.03]"
				>
					<DiemLogo class="size-4.5" />
				</span>
				<span class="flex items-baseline gap-2">
					<span class="text-sm font-semibold tracking-tight">{SITE.name}</span>
					{#if isDocsRoute}
						<span
							class="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wide text-muted-foreground uppercase"
						>
							Docs
						</span>
					{/if}
				</span>
			</a>

			<nav aria-label="Primary" class="hidden items-center gap-1 md:flex">
				{#each TOP_NAV_LINKS as link (link.href)}
					<a
						href={link.href}
						class="rounded-md px-2.5 py-1.5 text-sm transition-colors {isNavActive(link.href)
							? 'bg-muted/70 font-medium text-foreground'
							: 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}"
					>
						{link.label}
					</a>
				{/each}
			</nav>
		</div>

		<div class="flex items-center gap-2">
			<Button
				variant="outline"
				size="sm"
				onclick={onOpenSearch}
				class="h-8 gap-2 border-border/80 bg-card/60 px-2.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground sm:w-52 sm:justify-between lg:w-60"
				aria-label="Search documentation"
			>
				<span class="flex items-center gap-2">
					<Search class="size-3.5 shrink-0" />
					<span class="hidden text-xs sm:inline">Search docs...</span>
				</span>
				<Kbd.Root class="hidden text-[10px] sm:inline-flex">
					{isMac ? '⌘K' : 'Ctrl+K'}
				</Kbd.Root>
			</Button>

			<Button
				variant="ghost"
				size="icon-sm"
				href={SITE.repoUrl}
				target="_blank"
				rel="noreferrer"
				aria-label="View timetrack repository on GitHub"
				class="hidden text-muted-foreground hover:text-foreground sm:inline-flex"
			>
				<GithubIcon class="size-4" />
			</Button>

			<Button
				variant="ghost"
				size="icon-sm"
				onclick={toggleMode}
				aria-label="Toggle color theme"
				class="text-muted-foreground hover:text-foreground"
			>
				<Sun class="size-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
				<Moon
					class="absolute size-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0"
				/>
			</Button>

			{#if !isDocsRoute}
				<Button
					size="sm"
					href="/docs/getting-started"
					class="hidden h-8 px-3 text-xs sm:inline-flex"
				>
					Get Started
				</Button>
			{/if}

			<Sheet.Root bind:open={mobileMenuOpen}>
				<Sheet.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon-sm"
							aria-label="Open navigation menu"
							class="text-muted-foreground hover:text-foreground md:hidden"
						>
							<Menu class="size-4" />
						</Button>
					{/snippet}
				</Sheet.Trigger>
				<Sheet.Content side="right" class="w-80 p-0">
					<Sheet.Header class="border-b border-border px-5 py-4">
						<Sheet.Title class="flex items-center gap-2.5 text-sm font-semibold">
							<span
								class="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"
							>
								<DiemLogo class="size-4" />
							</span>
							{SITE.name}
						</Sheet.Title>
						<Sheet.Description class="text-xs text-muted-foreground">
							{SITE.subtitle} · Documentation
						</Sheet.Description>
					</Sheet.Header>

					<div class="flex flex-col gap-5 overflow-y-auto px-5 py-5">
						<div class="space-y-1">
							<p class="px-2 text-xs font-medium text-muted-foreground">Product</p>
							{#each TOP_NAV_LINKS as link (link.href)}
								<a
									href={link.href}
									onclick={() => (mobileMenuOpen = false)}
									class="block rounded-md px-2 py-2 text-sm text-foreground/90 transition-colors hover:bg-muted"
								>
									{link.label}
								</a>
							{/each}
						</div>

						<Separator />

						{#each DOC_SECTIONS as section (section.label)}
							<div class="space-y-1">
								<p class="px-2 text-xs font-medium text-muted-foreground">{section.label}</p>
								{#each section.items as item (item.slug)}
									{@const href = `/docs/${item.slug}`}
									<a
										{href}
										onclick={() => (mobileMenuOpen = false)}
										class="block rounded-md px-2 py-2 text-sm transition-colors {pathname === href
											? 'bg-muted font-medium text-foreground'
											: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
									>
										{item.title}
									</a>
								{/each}
							</div>
						{/each}

						<Separator />

						<a
							href={SITE.repoUrl}
							target="_blank"
							rel="noreferrer"
							onclick={() => (mobileMenuOpen = false)}
							class="inline-flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
						>
							<span class="inline-flex items-center gap-2">
								<GithubIcon class="size-4" />
								GitHub ({SITE.repoName})
							</span>
							<ArrowUpRight class="size-3.5 text-muted-foreground" />
						</a>
					</div>
				</Sheet.Content>
			</Sheet.Root>
		</div>
	</div>
</header>
