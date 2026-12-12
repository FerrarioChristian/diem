<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import List from '@lucide/svelte/icons/list';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { DOC_SECTIONS, type DocNavItem, type DocTocItem } from '#lib/docs/manifest.js';

	interface Props {
		current: DocNavItem;
		toc: DocTocItem[];
	}

	let { current, toc }: Props = $props();
	let navOpen = $state(false);
	let tocOpen = $state(false);
</script>

<div
	class="sticky top-14 z-30 -mx-4 mb-6 flex items-center justify-between gap-2 border-b border-border/80 bg-background/90 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden"
>
	<Sheet.Root bind:open={navOpen}>
		<Sheet.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="xs" class="gap-1.5 font-normal">
					<BookOpen class="size-3.5 text-muted-foreground" />
					<span class="max-w-44 truncate font-medium text-foreground">{current.shortTitle}</span>
					<ChevronDown class="size-3 text-muted-foreground" />
				</Button>
			{/snippet}
		</Sheet.Trigger>
		<Sheet.Content side="left" class="w-72 p-0">
			<Sheet.Header class="border-b border-border px-5 py-4">
				<Sheet.Title class="text-sm font-semibold">Documentation</Sheet.Title>
				<Sheet.Description class="text-xs text-muted-foreground">
					Browse Diem guides and reference pages
				</Sheet.Description>
			</Sheet.Header>
			<nav class="space-y-5 overflow-y-auto px-5 py-5">
				{#each DOC_SECTIONS as section (section.label)}
					<div>
						<p class="mb-2 text-xs font-semibold tracking-wider text-foreground uppercase">
							{section.label}
						</p>
						<ul class="space-y-1">
							{#each section.items as item (item.slug)}
								<li>
									<a
										href="/docs/{item.slug}"
										onclick={() => (navOpen = false)}
										class="block rounded-md px-2.5 py-1.5 text-sm transition-colors {item.slug ===
										current.slug
											? 'bg-muted font-medium text-foreground'
											: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'}"
									>
										{item.title}
									</a>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</nav>
		</Sheet.Content>
	</Sheet.Root>

	{#if toc.length > 0}
		<Sheet.Root bind:open={tocOpen}>
			<Sheet.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="xs" class="gap-1.5 text-muted-foreground">
						<List class="size-3.5" />
						<span>On this page</span>
					</Button>
				{/snippet}
			</Sheet.Trigger>
			<Sheet.Content side="right" class="w-72 p-0">
				<Sheet.Header class="border-b border-border px-5 py-4">
					<Sheet.Title class="text-sm font-semibold">On this page</Sheet.Title>
					<Sheet.Description class="text-xs text-muted-foreground">
						{current.title}
					</Sheet.Description>
				</Sheet.Header>
				<ul class="space-y-1 overflow-y-auto px-5 py-5 text-sm">
					{#each toc as item (item.id)}
						<li>
							<a
								href="#{item.id}"
								onclick={() => (tocOpen = false)}
								class="block rounded-md py-1.5 text-muted-foreground transition-colors hover:text-foreground {item.depth ===
								3
									? 'pl-4 text-xs'
									: 'pl-1'}"
							>
								{item.title}
							</a>
						</li>
					{/each}
				</ul>
			</Sheet.Content>
		</Sheet.Root>
	{/if}
</div>
