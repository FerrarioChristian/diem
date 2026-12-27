<script lang="ts">
	import Hash from '@lucide/svelte/icons/hash';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { cn } from '#lib/utils.js';
	import { fuzzyCommandFilter } from '#lib/utils/fuzzy.js';
	import * as m from '#lib/paraglide/messages.js';

	export interface TagOption {
		id: string;
		name: string;
		color: string;
	}

	interface Props {
		availableTags: TagOption[];
		selectedNames: string[];
		name?: string;
		id?: string;
		placeholder?: string;
		class?: string;
	}

	let {
		availableTags,
		selectedNames = $bindable<string[]>([]),
		name,
		id,
		placeholder = m.picker_add_tags(),
		class: className = ''
	}: Props = $props();

	let open = $state(false);
	let query = $state('');

	function normalize(raw: string): string {
		return raw.trim().replace(/^#+/, '').trim().toLowerCase();
	}

	let colorByName = $derived.by(() => {
		const record: Record<string, string> = {};
		for (const t of availableTags) {
			record[t.name] = t.color;
		}
		return record;
	});

	let normalizedQuery = $derived(normalize(query));

	let canCreateNew = $derived.by(() => {
		if (!normalizedQuery || normalizedQuery.length > 40) return false;
		if (availableTags.some((t) => t.name === normalizedQuery)) return false;
		if (selectedNames.includes(normalizedQuery)) return false;
		return true;
	});

	function toggleTag(tagName: string) {
		const n = normalize(tagName);
		if (!n) return;
		if (selectedNames.includes(n)) {
			selectedNames = selectedNames.filter((t) => t !== n);
		} else {
			selectedNames = [...selectedNames, n];
		}
	}

	function createAndAdd() {
		if (!canCreateNew) return;
		selectedNames = [...selectedNames, normalizedQuery];
		query = '';
	}

	function removeTag(tagName: string) {
		selectedNames = selectedNames.filter((t) => t !== tagName);
	}
	function tagCommandFilter(value: string, search: string, keywords?: string[]): number {
		if (value.startsWith('__create__:')) return 0.01;
		return fuzzyCommandFilter(value, search, keywords);
	}
</script>

{#if name}
	<input type="hidden" {name} value={JSON.stringify(selectedNames)} />
{/if}

<div class={cn('space-y-2', className)}>
	{#if selectedNames.length > 0}
		<div class="flex flex-wrap gap-1.5">
			{#each selectedNames as tagName (tagName)}
				{@const color = getCategoryColor(colorByName[tagName] ?? 'slate')}
				<Badge variant="outline" class="gap-1 pr-1.5 font-normal {color.badgeClass}">
					<Hash class="size-3 opacity-70" />
					<span>{tagName}</span>
					<button
						type="button"
						onclick={() => removeTag(tagName)}
						class="ml-0.5 rounded-full p-0.5 opacity-75 hover:bg-muted hover:opacity-100"
						aria-label={m.picker_remove_tag({ name: tagName })}
					>
						<X class="size-3" />
					</button>
				</Badge>
			{/each}
		</div>
	{/if}

	<Popover.Root bind:open>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					{id}
					variant="outline"
					role="combobox"
					aria-expanded={open}
					class="w-full justify-between border-transparent bg-input/50 font-normal text-muted-foreground hover:bg-input/70 dark:bg-input/50 dark:hover:bg-input/70"
				>
					<span class="flex min-w-0 items-center gap-2 truncate">
						<Hash class="size-3.5 shrink-0 opacity-70" />
						<span class="truncate">{placeholder}</span>
					</span>
					<ChevronsUpDown class="ml-2 size-4 shrink-0 opacity-70" />
				</Button>
			{/snippet}
		</Popover.Trigger>

		<Popover.Content
			align="start"
			class="w-auto max-w-80 min-w-[max(var(--bits-popover-anchor-width),16rem)] overflow-hidden p-0"
		>
			<Command.Root class="rounded-2xl" filter={tagCommandFilter}>
				<Command.Input
					bind:value={query}
					placeholder={m.picker_search_or_create_tag()}
					onkeydown={(e) => {
						if (e.key === 'Enter' && canCreateNew) {
							e.preventDefault();
							createAndAdd();
						}
					}}
				/>
				<Command.List>
					<Command.Empty>
						{#if canCreateNew}
							<button
								type="button"
								onclick={createAndAdd}
								class="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:underline"
							>
								<Plus class="size-3.5" />
								{m.picker_create_tag({ name: normalizedQuery })}
							</button>
						{:else}
							{m.picker_type_tag_hint()}
						{/if}
					</Command.Empty>
					<Command.Group>
						{#if canCreateNew}
							<Command.Item value={`__create__:${normalizedQuery}`} onSelect={createAndAdd}>
								<Plus class="size-3.5 text-muted-foreground" />
								<span>{m.picker_create_tag_prefix()} <strong>#{normalizedQuery}</strong></span>
							</Command.Item>
						{/if}
						{#each availableTags as tag (tag.id)}
							{@const color = getCategoryColor(tag.color)}
							<Command.Item
								value={tag.name}
								data-checked={selectedNames.includes(tag.name)}
								onSelect={() => toggleTag(tag.name)}
							>
								<span class="size-2 shrink-0 rounded-full {color.dotClass}"></span>
								<span class="truncate">#{tag.name}</span>
							</Command.Item>
						{/each}
					</Command.Group>
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>
</div>
