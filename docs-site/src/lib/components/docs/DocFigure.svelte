<script lang="ts">
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import X from '@lucide/svelte/icons/x';

	interface Props {
		src: string;
		alt: string;
		caption?: string;
	}

	let { src, alt, caption }: Props = $props();
	let open = $state(false);

	function handleKeydown(event: KeyboardEvent) {
		if (open && event.key === 'Escape') {
			open = false;
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<figure class="not-prose my-7 overflow-hidden rounded-xl border border-border bg-[#0d0d0d]">
	<div class="relative aspect-[16/10] w-full overflow-hidden bg-[#0d0d0d]">
		<img
			{src}
			{alt}
			loading="lazy"
			decoding="async"
			class="h-full w-full object-cover object-top"
		/>
		<button
			type="button"
			onclick={() => (open = true)}
			aria-label="Inspect full-resolution screenshot"
			class="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-neutral-200 backdrop-blur-sm transition-colors hover:bg-black hover:text-white"
		>
			<Maximize2 class="size-3" />
			<span>Expand</span>
		</button>
	</div>
	{#if caption}
		<figcaption
			class="border-t border-border/80 bg-card/40 px-4 py-2.5 text-xs text-muted-foreground"
		>
			{caption}
		</figcaption>
	{/if}
</figure>

{#if open}
	<div
		role="dialog"
		aria-modal="true"
		aria-label={caption ?? alt}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm sm:p-8"
	>
		<button
			type="button"
			aria-label="Close preview backdrop"
			onclick={() => (open = false)}
			class="fixed inset-0 cursor-default"
		></button>

		<div
			class="relative z-10 w-full max-w-6xl overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
		>
			<div class="flex items-center justify-between border-b border-border bg-card/70 px-4 py-2.5">
				<span class="truncate text-xs text-muted-foreground">{caption ?? alt}</span>
				<button
					type="button"
					onclick={() => (open = false)}
					aria-label="Close full-resolution preview"
					class="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground"
				>
					<X class="size-4" />
				</button>
			</div>
			<img {src} {alt} class="max-h-[82vh] w-full bg-[#0d0d0d] object-contain" />
		</div>
	</div>
{/if}
