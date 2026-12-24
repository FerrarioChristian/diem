<script lang="ts">
	import Folder from '@lucide/svelte/icons/folder';
	import Code from '@lucide/svelte/icons/code';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Dumbbell from '@lucide/svelte/icons/dumbbell';
	import Heart from '@lucide/svelte/icons/heart';
	import Home from '@lucide/svelte/icons/home';
	import Utensils from '@lucide/svelte/icons/utensils';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Music from '@lucide/svelte/icons/music';
	import Camera from '@lucide/svelte/icons/camera';
	import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
	import Palette from '@lucide/svelte/icons/palette';
	import Wrench from '@lucide/svelte/icons/wrench';
	import Plane from '@lucide/svelte/icons/plane';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { normalizeCategoryIcon } from '#lib/domain/category.js';

	interface Props {
		icon?: string | null;
		class?: string;
	}

	let { icon = 'folder', class: className = 'size-3.5' }: Props = $props();

	let resolved = $derived(normalizeCategoryIcon(icon));
</script>

{#if resolved === 'code'}
	<Code class={className} />
{:else if resolved === 'briefcase'}
	<Briefcase class={className} />
{:else if resolved === 'book-open'}
	<BookOpen class={className} />
{:else if resolved === 'dumbbell'}
	<Dumbbell class={className} />
{:else if resolved === 'heart'}
	<Heart class={className} />
{:else if resolved === 'home'}
	<Home class={className} />
{:else if resolved === 'utensils'}
	<Utensils class={className} />
{:else if resolved === 'shopping-bag'}
	<ShoppingBag class={className} />
{:else if resolved === 'music'}
	<Music class={className} />
{:else if resolved === 'camera'}
	<Camera class={className} />
{:else if resolved === 'gamepad-2'}
	<Gamepad2 class={className} />
{:else if resolved === 'palette'}
	<Palette class={className} />
{:else if resolved === 'wrench'}
	<Wrench class={className} />
{:else if resolved === 'plane'}
	<Plane class={className} />
{:else if resolved === 'sparkles'}
	<Sparkles class={className} />
{:else}
	<Folder class={className} />
{/if}
