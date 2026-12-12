<script lang="ts">
	import './layout.css';
	import type { Snippet } from 'svelte';
	import { ModeWatcher } from 'mode-watcher';
	import SiteHeader from '#lib/components/layout/SiteHeader.svelte';
	import SiteFooter from '#lib/components/layout/SiteFooter.svelte';
	import SearchDialog from '#lib/components/layout/SearchDialog.svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();
	let searchOpen = $state(false);
</script>

<ModeWatcher defaultMode="dark" />

<div class="flex min-h-dvh flex-col bg-background text-foreground">
	<SiteHeader onOpenSearch={() => (searchOpen = true)} />

	<main class="flex-1">
		{@render children()}
	</main>

	<SiteFooter />
</div>

<SearchDialog bind:open={searchOpen} />
