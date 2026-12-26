<script lang="ts">
	import { tick } from 'svelte';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import { fuzzyCommandFilter } from '#lib/utils/fuzzy.js';
	import * as m from '#lib/paraglide/messages.js';

	export interface ComboboxOption {
		value: string;
		label: string;
		keywords?: string[];
		dotClass?: string;
		disabled?: boolean;
	}

	interface Props {
		options: ComboboxOption[];
		value: string;
		id?: string;
		placeholder?: string;
		searchPlaceholder?: string;
		emptyText?: string;
		disabled?: boolean;
		class?: string;
		popoverClass?: string;
		ariaLabel?: string;
		triggerRef?: HTMLButtonElement | null;
		onValueChange?: (next: string) => void;
	}

	let {
		options,
		value = $bindable(''),
		id,
		placeholder = m.common_select_option(),
		searchPlaceholder = m.common_search(),
		emptyText = m.common_no_matches(),
		disabled = false,
		class: className = '',
		popoverClass = '',
		ariaLabel,
		triggerRef = $bindable(null),
		onValueChange
	}: Props = $props();

	let open = $state(false);

	let selectedOption = $derived(options.find((o) => o.value === value) ?? null);

	function selectOption(optValue: string) {
		value = optValue;
		onValueChange?.(optValue);
		open = false;
		tick().then(() => triggerRef?.focus());
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger bind:ref={triggerRef}>
		{#snippet child({ props })}
			<Button
				{...props}
				{id}
				{disabled}
				variant="outline"
				role="combobox"
				aria-expanded={open}
				aria-label={ariaLabel}
				onkeydown={(e) => {
					if (!disabled && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
						e.preventDefault();
						open = true;
					}
				}}
				class={cn(
					'h-8 justify-between border-transparent bg-input/50 bg-clip-border px-3 font-normal hover:bg-input/70 dark:bg-input/50 dark:hover:bg-input/70',
					!selectedOption && 'text-muted-foreground',
					className
				)}
			>
				<span class="flex min-w-0 items-center gap-2 truncate">
					{#if selectedOption?.dotClass}
						<span class="size-2 shrink-0 rounded-full {selectedOption.dotClass}"></span>
					{/if}
					<span class="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
				</span>
				<ChevronsUpDown class="ml-2 size-4 shrink-0 text-muted-foreground opacity-70" />
			</Button>
		{/snippet}
	</Popover.Trigger>

	<Popover.Content
		align="start"
		class={cn(
			'w-auto max-w-80 min-w-[max(var(--bits-popover-anchor-width),15rem)] overflow-hidden p-0',
			popoverClass
		)}
	>
		<Command.Root class="rounded-2xl" filter={fuzzyCommandFilter}>
			<Command.Input placeholder={searchPlaceholder} />
			<Command.List>
				<Command.Empty>{emptyText}</Command.Empty>
				<Command.Group>
					{#each options as opt (opt.value)}
						<Command.Item
							value={opt.value}
							keywords={[opt.label, ...(opt.keywords ?? [])]}
							disabled={opt.disabled}
							data-checked={value === opt.value}
							onSelect={() => selectOption(opt.value)}
						>
							{#if opt.dotClass}
								<span class="size-2 shrink-0 rounded-full {opt.dotClass}"></span>
							{/if}
							<span class="truncate">{opt.label}</span>
						</Command.Item>
					{/each}
				</Command.Group>
			</Command.List>
		</Command.Root>
	</Popover.Content>
</Popover.Root>
