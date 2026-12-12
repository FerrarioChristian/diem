<script lang="ts">
	import { page } from '$app/state';
	import { DOC_SECTIONS } from '#lib/docs/manifest.js';

	let pathname = $derived(page.url.pathname);
</script>

<aside aria-label="Documentation navigation" class="hidden w-60 shrink-0 lg:block xl:w-64">
	<div class="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto py-8 pr-6">
		<nav class="space-y-6">
			{#each DOC_SECTIONS as section (section.label)}
				<div>
					<p class="mb-2 px-2.5 text-xs font-semibold tracking-wider text-foreground uppercase">
						{section.label}
					</p>
					<ul class="space-y-0.5 border-l border-border/80">
						{#each section.items as item (item.slug)}
							{@const href = `/docs/${item.slug}`}
							{@const active = pathname === href}
							<li>
								<a
									{href}
									aria-current={active ? 'page' : undefined}
									class="-ml-px block border-l-2 py-1.5 pl-3.5 text-sm transition-colors {active
										? 'border-foreground font-medium text-foreground'
										: 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'}"
								>
									{item.shortTitle}
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</nav>
	</div>
</aside>
