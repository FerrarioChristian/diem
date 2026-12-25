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
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import { submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { TIME_SLOTS, TIME_SLOT_META, type TimeSlot } from '#lib/ui/focus.js';
	import type { RoutineGroupView } from '#lib/server/services/routine-group.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		categories: Array<{ id: string; name: string; color: string }>;
		editing?: RoutineGroupView | null;
		onClose: () => void;
	}

	let { open = $bindable(), categories, editing = null, onClose }: Props = $props();

	let name = $state('');
	let description = $state('');
	let categoryId = $state('__none__');
	let defaultTimeSlot = $state<TimeSlot>('FLEXIBLE');
	let preferredTime = $state('');
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);

	let categoryOptions = $derived<ComboboxOption[]>([
		{ value: '__none__', label: m.common_uncategorized() },
		...categories.map((cat) => ({
			value: cat.id,
			label: cat.name,
			dotClass: getCategoryColor(cat.color).dotClass
		}))
	]);

	let selectedTimeSlotLabel = $derived(TIME_SLOT_META[defaultTimeSlot].label);

	$effect(() => {
		if (open) {
			if (editing) {
				name = editing.name;
				description = editing.description ?? '';
				categoryId = editing.categoryId || '__none__';
				defaultTimeSlot = editing.defaultTimeSlot;
				preferredTime = editing.preferredTime ?? '';
			} else {
				name = '';
				description = '';
				categoryId = '__none__';
				defaultTimeSlot = 'FLEXIBLE';
				preferredTime = '';
			}
		}
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content onkeydown={(e) => submitFormOnModEnter(e, formEl)} class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>
				{editing ? m.routines_group_edit() : m.routines_group_new()}
			</Dialog.Title>
		</Dialog.Header>

		<form
			bind:this={formEl}
			method="POST"
			action={editing ? '?/updateGroup' : '?/createGroup'}
			use:enhance={() => {
				submitting = true;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success(
							editing ? m.routines_group_updated_toast() : m.routines_group_created_toast()
						);
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.routines_group_save_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			{#if editing}
				<input type="hidden" name="id" value={editing.id} />
			{/if}

			<div class="space-y-1.5">
				<Label for="rg-name">{m.common_name()}</Label>
				<Input
					id="rg-name"
					name="name"
					required
					maxlength={80}
					bind:value={name}
					placeholder={m.routines_group_name_placeholder()}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="rg-desc">{m.common_description()} ({m.common_optional()})</Label>
				<Textarea
					id="rg-desc"
					name="description"
					rows={2}
					maxlength={300}
					bind:value={description}
					placeholder={m.routines_group_desc_placeholder()}
				/>
			</div>

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="rg-slot">{m.time_slot()}</Label>
					<input type="hidden" name="defaultTimeSlot" value={defaultTimeSlot} />
					<Select.Root type="single" bind:value={defaultTimeSlot}>
						<Select.Trigger id="rg-slot" class="w-full">
							<span data-slot="select-value">{selectedTimeSlotLabel}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each TIME_SLOTS as slot (slot)}
									<Select.Item value={slot} label={TIME_SLOT_META[slot].label} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				<div class="space-y-1.5">
					<Label for="rg-time">
						{m.routines_group_suggested_time({ optional: m.common_optional() })}
					</Label>
					<TimePicker
						id="rg-time"
						name="preferredTime"
						bind:value={preferredTime}
						placeholder="HH:MM"
						class="w-full"
					/>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="rg-cat">{m.activities_category()}</Label>
				<input
					type="hidden"
					name="categoryId"
					value={categoryId === '__none__' ? '' : categoryId}
				/>
				<Combobox
					id="rg-cat"
					bind:value={categoryId}
					options={categoryOptions}
					placeholder={m.common_uncategorized()}
					searchPlaceholder={m.filter_search_categories()}
					class="w-full"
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
