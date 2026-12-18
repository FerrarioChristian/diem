<script lang="ts">
	import type { Snippet } from 'svelte';
	import Info from '@lucide/svelte/icons/info';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';

	interface Props {
		variant?: 'note' | 'tip' | 'warning';
		title?: string;
		children: Snippet;
	}

	let { variant = 'note', title, children }: Props = $props();

	const META = {
		note: {
			defaultTitle: 'Note',
			icon: Info,
			borderClass: 'border-l-foreground/45',
			iconClass: 'text-foreground/80'
		},
		tip: {
			defaultTitle: 'Tip',
			icon: Lightbulb,
			borderClass: 'border-l-emerald-500/75',
			iconClass: 'text-emerald-400'
		},
		warning: {
			defaultTitle: 'Important',
			icon: AlertTriangle,
			borderClass: 'border-l-amber-500/75',
			iconClass: 'text-amber-400'
		}
	} as const;

	let meta = $derived(META[variant]);
	let Icon = $derived(meta.icon);
</script>

<aside
	class="not-prose my-6 rounded-r-lg border border-l-2 border-border bg-card/45 px-4 py-3.5 {meta.borderClass}"
>
	<div
		class="flex items-center gap-2 text-xs font-semibold tracking-wide text-foreground uppercase"
	>
		<Icon class="size-3.5 shrink-0 {meta.iconClass}" />
		<span>{title ?? meta.defaultTitle}</span>
	</div>
	<div
		class="mt-2 text-sm leading-6 text-muted-foreground [&>p]:my-1.5 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0"
	>
		{@render children()}
	</div>
</aside>
