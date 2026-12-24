<script lang="ts" module>
	import type { Component } from 'svelte';
	import type { ShortcutId } from '#lib/shortcuts/registry.js';

	export interface ActionMenuItem {
		type?: 'item';
		label: string;
		icon?: Component<{ class?: string }>;
		iconClass?: string;
		shortcut?: ShortcutId;
		variant?: 'default' | 'destructive';
		disabled?: boolean;
		onSelect: () => void;
	}

	export type ActionMenuEntry = ActionMenuItem | { type: 'separator' };
	export type ActionMenuInput = ActionMenuEntry | null | undefined | false | '';
</script>

<script lang="ts">
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';

	let {
		variant,
		entries
	}: {
		variant: 'dropdown' | 'context';
		entries: ActionMenuInput[];
	} = $props();

	const normalizedEntries = $derived.by(() => {
		const result: ActionMenuEntry[] = [];
		for (const entry of entries) {
			if (!entry) continue;
			if (entry.type === 'separator') {
				if (result.length === 0 || result[result.length - 1]?.type === 'separator') {
					continue;
				}
				result.push(entry);
			} else {
				result.push(entry);
			}
		}
		if (result[result.length - 1]?.type === 'separator') {
			result.pop();
		}
		return result;
	});
</script>

{#each normalizedEntries as entry, i (entry.type === 'separator' ? `sep-${i}` : `${entry.label}-${i}`)}
	{#if entry.type === 'separator'}
		{#if variant === 'dropdown'}
			<DropdownMenu.Separator />
		{:else}
			<ContextMenu.Separator />
		{/if}
	{:else if variant === 'dropdown'}
		<DropdownMenu.Item
			variant={entry.variant}
			disabled={entry.disabled}
			onclick={() => entry.onSelect()}
		>
			{#if entry.icon}
				{@const Icon = entry.icon}
				<Icon class="size-4 {entry.iconClass ?? ''}" />
			{/if}
			{entry.label}
			{#if entry.shortcut}
				<DropdownMenu.Shortcut>
					<ShortcutHint id={entry.shortcut} variant="menu" />
				</DropdownMenu.Shortcut>
			{/if}
		</DropdownMenu.Item>
	{:else}
		<ContextMenu.Item
			variant={entry.variant}
			disabled={entry.disabled}
			onclick={() => entry.onSelect()}
		>
			{#if entry.icon}
				{@const Icon = entry.icon}
				<Icon class="size-4 {entry.iconClass ?? ''}" />
			{/if}
			{entry.label}
			{#if entry.shortcut}
				<ContextMenu.Shortcut>
					<ShortcutHint id={entry.shortcut} variant="menu" />
				</ContextMenu.Shortcut>
			{/if}
		</ContextMenu.Item>
	{/if}
{/each}
