<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import Search from '@lucide/svelte/icons/search';
	import FileText from '@lucide/svelte/icons/file-text';
	import Hash from '@lucide/svelte/icons/hash';
	import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { DOC_PAGES, getDocSearchIndex, type DocSearchEntry } from '#lib/docs/manifest.js';

	interface Props {
		open: boolean;
	}

	let { open = $bindable(false) }: Props = $props();

	let query = $state('');
	let activeIndex = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);

	const allEntries = getDocSearchIndex();

	let results = $derived.by<DocSearchEntry[]>(() => {
		const trimmed = query.trim().toLowerCase();
		if (!trimmed) {
			return DOC_PAGES.map((p) => ({
				slug: p.slug,
				pageTitle: p.title,
				section: p.section,
				heading: p.title,
				href: `/docs/${p.slug}`,
				excerpt: p.description,
				searchText: ''
			}));
		}

		const tokens = trimmed.split(/\s+/).filter(Boolean);
		const matched: Array<{ entry: DocSearchEntry; score: number }> = [];

		for (const entry of allEntries) {
			if (!tokens.every((t) => entry.searchText.includes(t))) continue;
			let score = 0;
			const headingLower = entry.heading.toLowerCase();
			const titleLower = entry.pageTitle.toLowerCase();
			if (headingLower === trimmed) score += 100;
			else if (headingLower.includes(trimmed)) score += 60;
			else if (titleLower.includes(trimmed)) score += 40;
			if (!entry.id) score += 10;
			matched.push({ entry, score });
		}

		matched.sort((a, b) => b.score - a.score);
		return matched.slice(0, 14).map((m) => m.entry);
	});

	$effect(() => {
		// Reset cursor whenever query or visibility changes
		void query;
		if (open) {
			activeIndex = 0;
			void tick().then(() => inputEl?.focus());
		} else {
			query = '';
		}
	});

	function handleGlobalKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			open = !open;
		}
	}

	function handleInputKeydown(event: KeyboardEvent) {
		if (results.length === 0) return;

		if (event.key === 'ArrowDown' || (event.ctrlKey && event.key.toLowerCase() === 'n')) {
			event.preventDefault();
			activeIndex = (activeIndex + 1) % results.length;
		} else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key.toLowerCase() === 'p')) {
			event.preventDefault();
			activeIndex = (activeIndex - 1 + results.length) % results.length;
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const target = results[activeIndex];
			if (target) navigateTo(target.href);
		}
	}

	async function navigateTo(href: string) {
		open = false;
		await tick();
		const hashIndex = href.indexOf('#');
		const hashId = hashIndex !== -1 ? href.slice(hashIndex + 1) : null;
		await goto(href);
		if (hashId) {
			await tick();
			requestAnimationFrame(() => {
				document.getElementById(hashId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
			});
		}
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<Dialog.Root bind:open>
	<Dialog.Content
		class="gap-0 overflow-hidden border-border bg-popover p-0 sm:max-w-xl"
		showCloseButton={false}
	>
		<Dialog.Header class="sr-only">
			<Dialog.Title>Search Documentation</Dialog.Title>
			<Dialog.Description>
				Search across Diem guides, concepts, and reference pages.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex items-center gap-2.5 border-b border-border px-4 py-3">
			<Search class="size-4 shrink-0 text-muted-foreground" />
			<input
				bind:this={inputEl}
				bind:value={query}
				onkeydown={handleInputKeydown}
				type="text"
				placeholder="Search guides, shortcuts, concepts, MCP tools..."
				class="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
				aria-label="Search documentation"
			/>
			<Kbd.Root class="shrink-0 text-[10px]">Esc</Kbd.Root>
		</div>

		<div class="max-h-96 overflow-y-auto p-2">
			{#if results.length === 0}
				<div class="px-4 py-10 text-center">
					<p class="text-sm font-medium text-foreground">No matching documentation found</p>
					<p class="mt-1 text-xs text-muted-foreground">
						Try searching for "Tomorrow", "Focus", "Pomodoro", "Overnight", "Shortcuts", or "MCP".
					</p>
				</div>
			{:else}
				<div
					class="px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
				>
					{query.trim() ? `Results (${results.length})` : 'Documentation Pages'}
				</div>
				<ul role="listbox" class="space-y-0.5">
					{#each results as entry, i (entry.href)}
						{@const isSelected = i === activeIndex}
						<li>
							<button
								type="button"
								role="option"
								aria-selected={isSelected}
								onmouseenter={() => (activeIndex = i)}
								onclick={() => navigateTo(entry.href)}
								class="flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors {isSelected
									? 'bg-muted text-foreground'
									: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
							>
								<span class="mt-0.5 shrink-0 text-muted-foreground">
									{#if entry.id}
										<Hash class="size-3.5" />
									{:else}
										<FileText class="size-3.5" />
									{/if}
								</span>

								<span class="min-w-0 flex-1">
									<span class="flex items-center gap-2">
										<span class="truncate text-sm font-medium text-foreground">
											{entry.heading}
										</span>
										<span
											class="shrink-0 rounded border border-border/80 bg-background/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
										>
											{entry.id ? entry.pageTitle : entry.section}
										</span>
									</span>
									<span class="mt-0.5 line-clamp-1 block text-xs text-muted-foreground">
										{entry.excerpt}
									</span>
								</span>

								{#if isSelected}
									<CornerDownLeft class="mt-1 size-3.5 shrink-0 text-muted-foreground" />
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		<div
			class="flex items-center justify-between border-t border-border bg-card/50 px-4 py-2 text-[11px] text-muted-foreground"
		>
			<div class="flex items-center gap-3">
				<span class="inline-flex items-center gap-1">
					<Kbd.Root class="text-[10px]">↑</Kbd.Root>
					<Kbd.Root class="text-[10px]">↓</Kbd.Root>
					Navigate
				</span>
				<span class="inline-flex items-center gap-1">
					<Kbd.Root class="text-[10px]">↵</Kbd.Root>
					Open
				</span>
			</div>
			<span class="font-mono text-[10px] opacity-75">Diem Docs Index</span>
		</div>
	</Dialog.Content>
</Dialog.Root>
