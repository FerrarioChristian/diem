<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import { handleRovingRadioKeydown, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { CATEGORY_COLORS, CATEGORY_COLOR_MAP, type CategoryColor } from '#lib/ui/colors.js';
	import {
		CATEGORY_ICONS,
		normalizeCategoryIcon,
		type CategoryIconKey
	} from '#lib/ui/category-icons.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		editing?: { id: string; name: string; color: string; icon?: string | null } | null;
		onClose: () => void;
	}

	let { open = $bindable(), editing = null, onClose }: Props = $props();
	let name = $state('');
	let selectedColor = $state<CategoryColor>('blue');
	let selectedIcon = $state<CategoryIconKey>('folder');
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let iconGridEl = $state<HTMLDivElement | null>(null);
	let colorGridEl = $state<HTMLDivElement | null>(null);
	const iconKeys = CATEGORY_ICONS.map((i) => i.key);

	$effect(() => {
		if (open) {
			name = editing?.name ?? '';
			selectedColor = (
				editing?.color && editing.color in CATEGORY_COLOR_MAP ? editing.color : 'blue'
			) as CategoryColor;
			selectedIcon = normalizeCategoryIcon(editing?.icon);
		}
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content onkeydown={(e) => submitFormOnModEnter(e, formEl)} class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>
				{editing ? m.categories_edit() : m.categories_new()}
			</Dialog.Title>
		</Dialog.Header>

		<form
			bind:this={formEl}
			method="POST"
			action={editing ? '?/update' : '?/create'}
			use:enhance={() => {
				submitting = true;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success(editing ? m.categories_updated_toast() : m.categories_created_toast());
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.categories_save_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			{#if editing}
				<input type="hidden" name="id" value={editing.id} />
			{/if}
			<input type="hidden" name="color" value={selectedColor} />
			<input type="hidden" name="icon" value={selectedIcon} />

			<div class="space-y-1.5">
				<Label for="cat-name">{m.common_name()}</Label>
				<Input
					id="cat-name"
					name="name"
					required
					maxlength={60}
					bind:value={name}
					placeholder={m.categories_name_placeholder()}
				/>
			</div>

			<div class="space-y-2">
				<Label>{m.categories_icon_label()}</Label>
				<div
					bind:this={iconGridEl}
					role="radiogroup"
					tabindex={-1}
					aria-label={m.categories_icon_label()}
					onkeydown={(e) =>
						handleRovingRadioKeydown(
							e,
							iconKeys,
							selectedIcon,
							(next) => (selectedIcon = next),
							(val) => iconGridEl?.querySelector<HTMLButtonElement>(`[data-icon-key="${val}"]`)
						)}
					class="grid grid-cols-8 gap-1.5"
				>
					{#each CATEGORY_ICONS as item (item.key)}
						<button
							type="button"
							role="radio"
							aria-checked={selectedIcon === item.key}
							tabindex={selectedIcon === item.key ? 0 : -1}
							data-icon-key={item.key}
							onclick={() => (selectedIcon = item.key)}
							title={item.label}
							aria-label={item.label}
							class="flex h-9 items-center justify-center rounded-lg border transition-colors {selectedIcon ===
							item.key
								? 'border-foreground bg-muted text-foreground'
								: 'border-border text-muted-foreground hover:bg-muted/40 hover:text-foreground'}"
						>
							<CategoryIcon icon={item.key} class="size-4" />
						</button>
					{/each}
				</div>
			</div>

			<div class="space-y-2">
				<Label>{m.categories_color_stats_label({ label: m.categories_color() })}</Label>
				<div
					bind:this={colorGridEl}
					role="radiogroup"
					tabindex={-1}
					aria-label={m.categories_color()}
					onkeydown={(e) =>
						handleRovingRadioKeydown(
							e,
							CATEGORY_COLORS,
							selectedColor,
							(next) => (selectedColor = next),
							(val) => colorGridEl?.querySelector<HTMLButtonElement>(`[data-color-key="${val}"]`)
						)}
					class="grid grid-cols-4 gap-2"
				>
					{#each CATEGORY_COLORS as colorKey (colorKey)}
						{@const token = CATEGORY_COLOR_MAP[colorKey]}
						<button
							type="button"
							role="radio"
							aria-checked={selectedColor === colorKey}
							tabindex={selectedColor === colorKey ? 0 : -1}
							data-color-key={colorKey}
							onclick={() => (selectedColor = colorKey)}
							class="flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors {selectedColor ===
							colorKey
								? 'border-foreground bg-muted/70'
								: 'border-border hover:bg-muted/40'}"
						>
							<span class="size-2.5 shrink-0 rounded-full {token.dotClass}"></span>
							<span class="truncate">{token.label}</span>
						</button>
					{/each}
				</div>
			</div>

			<Dialog.Footer class="pt-2">
				<Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
				<Button type="submit" disabled={submitting}>
					{editing ? m.common_save() : m.common_create()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
