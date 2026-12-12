<script lang="ts">
	import { onMount } from 'svelte';
	import type { DocTocItem } from '#lib/docs/manifest.js';

	interface Props {
		items: DocTocItem[];
		slug: string;
	}

	let { items, slug }: Props = $props();

	let activeId = $state<string>('');

	$effect(() => {
		// Reset active heading when changing doc page
		void slug;
		activeId = items[0]?.id ?? '';
	});

	onMount(() => {
		const updateActive = () => {
			if (items.length === 0) return;
			const scrollPos = window.scrollY + 120;
			let current = items[0].id;
			for (const item of items) {
				const el = document.getElementById(item.id);
				if (el && el.offsetTop <= scrollPos) {
					current = item.id;
				}
			}
			activeId = current;
		};

		updateActive();
		window.addEventListener('scroll', updateActive, { passive: true });
		return () => window.removeEventListener('scroll', updateActive);
	});
</script>

<aside aria-label="On this page" class="hidden w-56 shrink-0 xl:block">
	<div class="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto py-8 pl-6">
		{#if items.length > 0}
			<p class="mb-3 text-xs font-semibold tracking-wider text-foreground uppercase">
				On this page
			</p>
			<ul class="space-y-1.5 border-l border-border/80 text-xs">
				{#each items as item (item.id)}
					{@const isActive = activeId === item.id}
					<li>
						<a
							href="#{item.id}"
							onclick={() => (activeId = item.id)}
							class="-ml-px block border-l-2 py-0.5 leading-5 transition-colors {item.depth === 3
								? 'pl-5'
								: 'pl-3'} {isActive
								? 'border-foreground font-medium text-foreground'
								: 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'}"
						>
							{item.title}
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</aside>
