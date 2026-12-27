<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Search from '@lucide/svelte/icons/search';
	import Menu from '@lucide/svelte/icons/menu';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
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
	let scrollY = $state(0);
	let activeSection = $state<string>('');

	let pathname = $derived(page.url.pathname);
	let isDocsRoute = $derived(pathname.startsWith('/docs'));
	let scrolled = $derived(scrollY > 18);

	const SECTION_IDS = ['workflow', 'concepts', 'keyboard', 'stack'] as const;

	onMount(() => {
		isMac = /Mac|iPhone|iPod|iPad/i.test(navigator.platform || navigator.userAgent);

		const updateSection = () => {
			if (window.location.pathname !== '/') {
				activeSection = '';
				return;
			}
			const probe = window.scrollY + 180;
			let current = '';
			for (const id of SECTION_IDS) {
				const el = document.getElementById(id);
				if (el && el.offsetTop <= probe) {
					current = `/#${id}`;
				}
			}
			activeSection = current;
		};

		updateSection();
		window.addEventListener('scroll', updateSection, { passive: true });
		return () => window.removeEventListener('scroll', updateSection);
	});

	function isNavActive(href: string): boolean {
		if (href.startsWith('/docs')) return isDocsRoute;
		if (pathname === '/' && activeSection === href) return true;
		return false;
	}
</script>

<svelte:window bind:scrollY />

<header
	class="sticky top-0 z-40 h-16 w-full border-b backdrop-blur-xl transition-all duration-300 {scrolled ||
	isDocsRoute
		? 'border-border/80 bg-background/80 shadow-[0_8px_32px_-16px_rgba(0,0,0,0.55)]'
		: 'border-border/35 bg-background/45'}"
>
	<!-- Subtle Top Specular Edge when scrolled -->
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-foreground/15 to-transparent transition-opacity duration-300 {scrolled
			? 'opacity-100'
			: 'opacity-0'}"
	></div>

	<div
		class="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"
	>
		<!-- Brand Lockup -->
		<div class="flex items-center gap-3">
			<a
				href="/"
				class="group flex items-center gap-2.5 text-foreground focus-visible:outline-none"
			>
				<span
					class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs transition-transform duration-200 group-hover:scale-[1.04]"
				>
					<DiemLogo class="size-4.5" />
				</span>
				<span class="flex items-center gap-2">
					<span class="text-[15px] font-semibold tracking-tight">{SITE.name}</span>
					{#if isDocsRoute}
						<span
							class="rounded-full border border-border bg-muted/80 px-2 py-0.5 font-mono text-[10px] font-medium tracking-wider text-muted-foreground uppercase"
						>
							Docs
						</span>
					{/if}
				</span>
			</a>
		</div>

		<!-- Centered Floating Pill Navigation (Desktop) -->
		<nav
			aria-label="Primary"
			class="hidden items-center gap-0.5 rounded-full border border-border/75 bg-card/60 p-1 backdrop-blur-md md:flex"
		>
			{#each TOP_NAV_LINKS as link (link.href)}
				{@const active = isNavActive(link.href)}
				<a
					href={link.href}
					class="rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 {active
						? 'bg-foreground text-background shadow-xs'
						: 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}"
				>
					{link.label}
				</a>
			{/each}
		</nav>

		<!-- Right Utility Cluster -->
		<div class="flex items-center gap-1.5 sm:gap-2">
			<Button
				variant="outline"
				size="sm"
				onclick={onOpenSearch}
				class="h-8 gap-2 rounded-full border-border/80 bg-card/65 px-3 text-muted-foreground hover:bg-muted/70 hover:text-foreground sm:w-44 sm:justify-between lg:w-52"
				aria-label="Search documentation"
			>
				<span class="flex items-center gap-2">
					<Search class="size-3.5 shrink-0" />
					<span class="hidden text-xs sm:inline">Search docs...</span>
				</span>
				<Kbd.Root class="hidden rounded-full px-1.5 text-[10px] sm:inline-flex">
					{isMac ? '⌘K' : 'Ctrl+K'}
				</Kbd.Root>
			</Button>

			<Button
				variant="ghost"
				size="icon-sm"
				href={SITE.repoUrl}
				target="_blank"
				rel="noreferrer"
				aria-label="View {SITE.repoName} repository on GitHub"
				class="hidden rounded-full text-muted-foreground hover:text-foreground sm:inline-flex"
			>
				<GithubIcon class="size-4" />
			</Button>

			<Button
				variant="outline"
				size="sm"
				href={SITE.appUrl}
				target="_blank"
				rel="noreferrer"
				class="hidden h-8 gap-1.5 rounded-full border-border/80 bg-card/65 px-3 text-xs text-foreground hover:bg-muted/70 sm:inline-flex"
			>
				Open App
				<ArrowUpRight class="size-3.5 text-muted-foreground" />
			</Button>

			{#if !isDocsRoute}
				<Button
					size="sm"
					href="/docs/getting-started"
					class="hidden h-8 gap-1.5 rounded-full px-3.5 text-xs lg:inline-flex"
				>
					Get Started
					<ArrowRight class="size-3" />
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
							class="rounded-full text-muted-foreground hover:text-foreground md:hidden"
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
							href={SITE.appUrl}
							target="_blank"
							rel="noreferrer"
							onclick={() => (mobileMenuOpen = false)}
							class="inline-flex items-center justify-between rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
						>
							<span>Open App</span>
							<ArrowUpRight class="size-3.5" />
						</a>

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
