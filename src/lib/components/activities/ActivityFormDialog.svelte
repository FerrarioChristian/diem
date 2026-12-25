<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import FormAssistButton from '#lib/components/shared/FormAssistButton.svelte';
	import TagPicker, { type TagOption } from '#lib/components/shared/TagPicker.svelte';
	import type { AiSuggestFieldsResponse } from '#lib/schemas/ai.js';
	import { submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { FOCUS_LEVELS, FOCUS_LEVEL_META, type FocusLevel } from '#lib/ui/focus.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		categories: Array<{ id: string; name: string; color: string }>;
		tags?: TagOption[];
		editing?: {
			id: string;
			name: string;
			description: string | null;
			categoryId: string | null;
			focusLevel?: FocusLevel;
			defaultEstimatedMinutes?: number | null;
			tags?: TagOption[];
		} | null;
		onClose: () => void;
	}

	let { open = $bindable(), categories, tags = [], editing = null, onClose }: Props = $props();

	let name = $state('');
	let description = $state('');
	let categoryId = $state('__none__');
	let newCategoryName = $state('');
	let focusLevel = $state<FocusLevel>('HIGH');
	let defaultEstimatedMinutes = $state('');
	let tagNames = $state<string[]>([]);
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);

	function applyFormSuggestions(res: AiSuggestFieldsResponse): string[] {
		const applied: string[] = [];
		if (res.categoryId && categories.some((c) => c.id === res.categoryId)) {
			categoryId = res.categoryId;
			newCategoryName = '';
			if (res.categoryName) applied.push(res.categoryName);
		}
		if (res.focusLevel) {
			focusLevel = res.focusLevel;
			applied.push(FOCUS_LEVEL_META[res.focusLevel].label);
		}
		if (res.estimatedMinutes) {
			defaultEstimatedMinutes = String(res.estimatedMinutes);
			applied.push(`${res.estimatedMinutes} ${m.common_minutes_short()}`);
		}
		return applied;
	}

	let categoryOptions = $derived<ComboboxOption[]>([
		{ value: '__none__', label: m.common_uncategorized() },
		...categories.map((cat) => ({
			value: cat.id,
			label: cat.name,
			dotClass: getCategoryColor(cat.color).dotClass
		}))
	]);

	let selectedFocusLabel = $derived(FOCUS_LEVEL_META[focusLevel].label);

	$effect(() => {
		if (open) {
			name = editing?.name ?? '';
			description = editing?.description ?? '';
			categoryId = editing?.categoryId || '__none__';
			newCategoryName = '';
			focusLevel = editing?.focusLevel ?? 'HIGH';
			defaultEstimatedMinutes = editing?.defaultEstimatedMinutes
				? String(editing.defaultEstimatedMinutes)
				: '';
			tagNames = editing?.tags ? editing.tags.map((t) => t.name) : [];
		}
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="max-h-[90vh] overflow-y-auto sm:max-w-lg"
	>
		<Dialog.Header>
			<Dialog.Title>
				{editing ? m.activities_edit() : m.activities_new()}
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
						toast.success(editing ? m.activities_updated_toast() : m.activities_created_toast());
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.activities_save_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			{#if editing}
				<input type="hidden" name="id" value={editing.id} />
			{/if}
			<input type="hidden" name="focusLevel" value={focusLevel} />

			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<Label for="act-name">{m.common_name()}</Label>
					<FormAssistButton
						target="activity"
						title={name}
						{description}
						disabled={submitting}
						onApply={applyFormSuggestions}
					/>
				</div>
				<Input
					id="act-name"
					name="name"
					required
					maxlength={100}
					bind:value={name}
					placeholder={m.activities_name_placeholder()}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="act-desc">{m.common_description()}</Label>
				<Textarea
					id="act-desc"
					name="description"
					rows={2}
					maxlength={500}
					bind:value={description}
					placeholder={m.activities_desc_placeholder()}
				/>
			</div>

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="act-focus">{m.focus_level()}</Label>
					<Select.Root type="single" bind:value={focusLevel}>
						<Select.Trigger id="act-focus" class="w-full">
							<span data-slot="select-value" class="flex items-center gap-1.5">
								<span class="size-2 rounded-full {FOCUS_LEVEL_META[focusLevel].dotClass}"></span>
								{selectedFocusLabel}
							</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each FOCUS_LEVELS as lvl (lvl)}
									<Select.Item value={lvl} label={FOCUS_LEVEL_META[lvl].label}>
										<span class="flex items-center gap-2">
											<span class="size-2 rounded-full {FOCUS_LEVEL_META[lvl].dotClass}"></span>
											{FOCUS_LEVEL_META[lvl].label}
										</span>
									</Select.Item>
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				<div class="space-y-1.5">
					<Label for="act-est">{m.activities_default_session_label()}</Label>
					<Input
						id="act-est"
						name="defaultEstimatedMinutes"
						type="number"
						min={1}
						max={720}
						placeholder="60"
						bind:value={defaultEstimatedMinutes}
					/>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="act-cat">{m.activities_category()}</Label>
				<input
					type="hidden"
					name="categoryId"
					value={categoryId === '__none__' ? '' : categoryId}
				/>
				<Combobox
					id="act-cat"
					bind:value={categoryId}
					options={categoryOptions}
					placeholder={m.common_uncategorized()}
					searchPlaceholder={m.filter_search_categories()}
					class="w-full"
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="act-new-cat" class="text-sm text-muted-foreground">
					{m.activities_or_create_category({ optional: m.common_optional() })}
				</Label>
				<Input
					id="act-new-cat"
					name="newCategoryName"
					maxlength={60}
					bind:value={newCategoryName}
					placeholder={m.activities_new_category_placeholder()}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="act-tags">
					{m.activities_tags_optional({ optional: m.common_optional() })}
				</Label>
				<TagPicker
					id="act-tags"
					name="tagNames"
					availableTags={tags}
					bind:selectedNames={tagNames}
				/>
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
