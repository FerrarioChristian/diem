<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import { submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import type { GoalProgressView } from '#lib/server/services/goal.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		categories: Array<{ id: string; name: string }>;
		activities: Array<{ id: string; name: string }>;
		editing?: GoalProgressView | null;
		onClose: () => void;
	}

	let { open = $bindable(), categories, activities, editing = null, onClose }: Props = $props();

	let period = $state<'WEEKLY' | 'MONTHLY'>('WEEKLY');
	let goalType = $state<'TARGET' | 'LIMIT'>('TARGET');
	let scope = $state<'global' | 'category' | 'activity'>('global');
	let categoryId = $state('');
	let activityId = $state('');
	let hours = $state(5);
	let minutes = $state(0);
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);

	let periodLabel = $derived(
		period === 'MONTHLY' ? m.goals_period_monthly() : m.goals_period_weekly()
	);
	let goalTypeLabel = $derived(goalType === 'LIMIT' ? m.goals_type_limit() : m.goals_type_target());
	let scopeLabel = $derived(
		scope === 'category'
			? m.goals_scope_category()
			: scope === 'activity'
				? m.goals_scope_activity()
				: m.goals_scope_global()
	);
	let categoryOptions = $derived<ComboboxOption[]>(
		categories.map((c) => ({ value: c.id, label: c.name }))
	);
	let activityOptions = $derived<ComboboxOption[]>(
		activities.map((a) => ({ value: a.id, label: a.name }))
	);

	$effect(() => {
		if (open) {
			if (editing) {
				period = editing.period;
				goalType = editing.goalType;
				scope = editing.scope;
				categoryId = editing.categoryId ?? '';
				activityId = editing.activityId ?? '';
				hours = Math.floor(editing.targetMinutes / 60);
				minutes = editing.targetMinutes % 60;
			} else {
				period = 'WEEKLY';
				goalType = 'TARGET';
				scope = 'global';
				categoryId = categories[0]?.id ?? '';
				activityId = activities[0]?.id ?? '';
				hours = 5;
				minutes = 0;
			}
		}
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content onkeydown={(e) => submitFormOnModEnter(e, formEl)} class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{editing ? m.goals_edit() : m.goals_new()}</Dialog.Title>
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
						toast.success(editing ? m.goals_updated_toast() : m.goals_created_toast());
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.goals_save_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			{#if editing}
				<input type="hidden" name="id" value={editing.id} />
			{/if}

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="goal-period">{m.goals_period()}</Label>
					<input type="hidden" name="period" value={period} />
					<Select.Root type="single" bind:value={period}>
						<Select.Trigger id="goal-period" class="w-full">
							<span data-slot="select-value">{periodLabel}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="WEEKLY" label={m.goals_period_weekly()} />
								<Select.Item value="MONTHLY" label={m.goals_period_monthly()} />
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				<div class="space-y-1.5">
					<Label for="goal-type">{m.goals_type()}</Label>
					<input type="hidden" name="goalType" value={goalType} />
					<Select.Root type="single" bind:value={goalType}>
						<Select.Trigger id="goal-type" class="w-full">
							<span data-slot="select-value">{goalTypeLabel}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="TARGET" label={m.goals_type_target()} />
								<Select.Item value="LIMIT" label={m.goals_type_limit()} />
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="goal-scope">{m.goals_scope()}</Label>
				<input type="hidden" name="scope" value={scope} />
				<Select.Root type="single" bind:value={scope}>
					<Select.Trigger id="goal-scope" class="w-full">
						<span data-slot="select-value">{scopeLabel}</span>
					</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="global" label={m.goals_scope_global()} />
							<Select.Item
								value="category"
								label={m.goals_scope_category()}
								disabled={categories.length === 0}
							/>
							<Select.Item
								value="activity"
								label={m.goals_scope_activity()}
								disabled={activities.length === 0}
							/>
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>

			{#if scope === 'category'}
				<div class="space-y-1.5">
					<Label for="goal-cat">{m.goals_scope_category()}</Label>
					<input type="hidden" name="categoryId" value={categoryId} />
					<Combobox
						id="goal-cat"
						bind:value={categoryId}
						options={categoryOptions}
						placeholder={m.goals_scope_category()}
						searchPlaceholder={m.filter_search_categories()}
						class="w-full"
					/>
				</div>
			{:else if scope === 'activity'}
				<div class="space-y-1.5">
					<Label for="goal-act">{m.goals_scope_activity()}</Label>
					<input type="hidden" name="activityId" value={activityId} />
					<Combobox
						id="goal-act"
						bind:value={activityId}
						options={activityOptions}
						placeholder={m.goals_scope_activity()}
						searchPlaceholder={m.tomorrow_search_activities()}
						class="w-full"
					/>
				</div>
			{/if}

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="goal-hours">{m.goals_target_hours()}</Label>
					<Input id="goal-hours" name="hours" type="number" min={0} max={999} bind:value={hours} />
				</div>
				<div class="space-y-1.5">
					<Label for="goal-minutes">{m.goals_target_minutes()}</Label>
					<Input
						id="goal-minutes"
						name="minutes"
						type="number"
						min={0}
						max={59}
						step={5}
						bind:value={minutes}
					/>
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
