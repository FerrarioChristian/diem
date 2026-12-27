<script lang="ts">
	import { enhance } from '$app/forms';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import X from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import FormAssistButton from '#lib/components/shared/FormAssistButton.svelte';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import TagPicker, { type TagOption } from '#lib/components/shared/TagPicker.svelte';
	import type { AiSuggestFieldsResponse } from '#lib/schemas/ai.js';
	import { handleRovingRadioKeydown, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import {
		FOCUS_LEVELS,
		FOCUS_LEVEL_META,
		TIME_SLOTS,
		TIME_SLOT_META,
		type FocusLevel,
		type TimeSlot
	} from '#lib/ui/focus.js';
	import type { RoutineGroupView } from '#lib/server/services/routine-group.service.js';
	import type { RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		groups: RoutineGroupView[];
		categories: Array<{ id: string; name: string; color: string }>;
		activities: Array<{ id: string; name: string }>;
		tags?: TagOption[];
		editing?: RoutineView | null;
		onClose: () => void;
	}

	const WEEKDAYS = $derived([
		{ id: 1, label: m.calendar_day_mon() },
		{ id: 2, label: m.calendar_day_tue() },
		{ id: 3, label: m.calendar_day_wed() },
		{ id: 4, label: m.calendar_day_thu() },
		{ id: 5, label: m.calendar_day_fri() },
		{ id: 6, label: m.calendar_day_sat() },
		{ id: 7, label: m.calendar_day_sun() }
	]);

	let {
		open = $bindable(),
		groups,
		categories,
		activities,
		tags = [],
		editing = null,
		onClose
	}: Props = $props();

	let name = $state('');
	let description = $state('');
	let selectedGroupIds = $state<string[]>([]);
	let groupPickerValue = $state('');
	let showNewGroupInput = $state(false);
	let newGroupName = $state('');
	let categoryId = $state('__auto__');
	let focusLevel = $state<FocusLevel>('LOW');
	let timeSlot = $state<TimeSlot>('FLEXIBLE');
	let preferredTime = $state('');
	let estimatedMinutes = $state(10);
	let recurrenceType = $state<'DAYS_INTERVAL' | 'WEEKLY_DAYS' | 'MONTHLY_DATE'>('DAYS_INTERVAL');
	let frequencyDays = $state(7);
	let selectedWeekdays = $state<number[]>([1]);
	let targetDayOfMonth = $state(1);
	let activityId = $state('__none__');
	let checklistItems = $state<string[]>([]);
	let tagNames = $state<string[]>([]);
	let newStepText = $state('');
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let intervalBtnEl = $state<HTMLButtonElement | null>(null);
	let weeklyBtnEl = $state<HTMLButtonElement | null>(null);
	let monthlyBtnEl = $state<HTMLButtonElement | null>(null);

	function applyFormSuggestions(res: AiSuggestFieldsResponse): string[] {
		const applied: string[] = [];
		if (res.categoryId && categories.some((c) => c.id === res.categoryId)) {
			categoryId = res.categoryId;
			if (res.categoryName) applied.push(res.categoryName);
		}
		if (res.focusLevel) {
			focusLevel = res.focusLevel;
			applied.push(FOCUS_LEVEL_META[res.focusLevel].label);
		}
		if (res.estimatedMinutes) {
			estimatedMinutes = res.estimatedMinutes;
			applied.push(`${res.estimatedMinutes} ${m.common_minutes_short()}`);
		}
		return applied;
	}

	let selectedGroups = $derived(groups.filter((g) => selectedGroupIds.includes(g.id)));

	let inheritedGroupCategory = $derived(
		selectedGroups.find((g) => g.categoryName !== null) ?? null
	);

	let categoryOptions = $derived<ComboboxOption[]>([
		{
			value: '__auto__',
			label: inheritedGroupCategory?.categoryName
				? m.routines_auto_group_category({ name: inheritedGroupCategory.categoryName })
				: m.common_uncategorized(),
			dotClass: inheritedGroupCategory?.categoryName
				? getCategoryColor(inheritedGroupCategory.categoryColor).dotClass
				: undefined
		},
		...categories.map((cat) => ({
			value: cat.id,
			label: cat.name,
			dotClass: getCategoryColor(cat.color).dotClass
		}))
	]);

	let addGroupOptions = $derived<ComboboxOption[]>([
		...groups
			.filter((grp) => !selectedGroupIds.includes(grp.id))
			.map((grp) => ({
				value: grp.id,
				label: grp.name,
				dotClass: grp.categoryName ? getCategoryColor(grp.categoryColor).dotClass : undefined,
				keywords: grp.categoryName ? [grp.categoryName] : undefined
			})),
		{ value: '__new__', label: `+ ${m.routines_group_new()}` }
	]);

	let selectedFocusLabel = $derived(FOCUS_LEVEL_META[focusLevel].label);
	let selectedTimeSlotLabel = $derived(TIME_SLOT_META[timeSlot].label);

	let activityOptions = $derived<ComboboxOption[]>([
		{ value: '__none__', label: m.common_none() },
		...activities.map((act) => ({ value: act.id, label: act.name }))
	]);

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			if (editing) {
				name = editing.name;
				description = editing.description ?? '';
				selectedGroupIds = [...editing.groupIds];
				groupPickerValue = '';
				showNewGroupInput = false;
				newGroupName = '';
				categoryId = editing.explicitCategoryId || '__auto__';
				focusLevel = editing.focusLevel;
				timeSlot = editing.timeSlot;
				preferredTime = editing.preferredTime ?? '';
				estimatedMinutes = editing.estimatedMinutes;
				recurrenceType = editing.recurrenceType;
				frequencyDays = editing.frequencyDays ?? 7;
				selectedWeekdays = editing.targetDaysOfWeek?.length ? [...editing.targetDaysOfWeek] : [1];
				targetDayOfMonth = editing.targetDayOfMonth ?? 1;
				activityId = editing.activityId || '__none__';
				checklistItems = editing.checklistItems.map((i) => i.label);
				tagNames = editing.tags.map((t) => t.name);
			} else {
				name = '';
				description = '';
				selectedGroupIds = [];
				groupPickerValue = '';
				showNewGroupInput = false;
				newGroupName = '';
				categoryId = '__auto__';
				focusLevel = 'LOW';
				timeSlot = 'FLEXIBLE';
				preferredTime = '';
				estimatedMinutes = 10;
				recurrenceType = 'DAYS_INTERVAL';
				frequencyDays = 7;
				selectedWeekdays = [1, 4];
				targetDayOfMonth = 1;
				activityId = '__none__';
				checklistItems = [];
				tagNames = [];
			}
			newStepText = '';
		}
		wasOpen = open;
	});

	function handlePickGroup(val: string) {
		if (val === '__new__') {
			showNewGroupInput = true;
		} else if (val && !selectedGroupIds.includes(val)) {
			selectedGroupIds = [...selectedGroupIds, val];
		}
		groupPickerValue = '';
	}

	function removeGroup(id: string) {
		selectedGroupIds = selectedGroupIds.filter((gid) => gid !== id);
	}

	function toggleWeekday(day: number) {
		if (selectedWeekdays.includes(day)) {
			if (selectedWeekdays.length > 1) {
				selectedWeekdays = selectedWeekdays.filter((d) => d !== day);
			}
		} else {
			selectedWeekdays = [...selectedWeekdays, day].sort((a, b) => a - b);
		}
	}

	function addChecklistStep() {
		const trimmed = newStepText.trim();
		if (!trimmed) return;
		checklistItems = [...checklistItems, trimmed];
		newStepText = '';
	}

	function moveStep(index: number, delta: -1 | 1) {
		const target = index + delta;
		if (target < 0 || target >= checklistItems.length) return;
		const copy = [...checklistItems];
		[copy[index], copy[target]] = [copy[target], copy[index]];
		checklistItems = copy;
	}

	function removeStep(index: number) {
		checklistItems = checklistItems.filter((_, i) => i !== index);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="max-h-[90vh] overflow-y-auto sm:max-w-xl"
	>
		<Dialog.Header>
			<Dialog.Title>{editing ? m.routines_edit() : m.routines_new()}</Dialog.Title>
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
						toast(editing ? m.routines_updated_toast() : m.routines_created_toast());
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.routines_save_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			{#if editing}
				<input type="hidden" name="id" value={editing.id} />
			{/if}
			<input type="hidden" name="groupIds" value={JSON.stringify(selectedGroupIds)} />
			<input type="hidden" name="categoryId" value={categoryId === '__auto__' ? '' : categoryId} />
			<input type="hidden" name="focusLevel" value={focusLevel} />
			<input type="hidden" name="timeSlot" value={timeSlot} />
			<input type="hidden" name="recurrenceType" value={recurrenceType} />
			<input type="hidden" name="targetDaysOfWeek" value={JSON.stringify(selectedWeekdays)} />
			{#if recurrenceType === 'MONTHLY_DATE'}
				<input type="hidden" name="targetDayOfMonth" value={targetDayOfMonth} />
			{/if}
			<input type="hidden" name="checklistItems" value={JSON.stringify(checklistItems)} />

			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<Label for="rt-name">{m.common_name()}</Label>
					<FormAssistButton
						target="routine"
						title={name}
						{description}
						disabled={submitting}
						onApply={applyFormSuggestions}
					/>
				</div>
				<Input
					id="rt-name"
					name="name"
					required
					maxlength={120}
					bind:value={name}
					placeholder={m.routines_name_placeholder()}
				/>
			</div>

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="rt-cat">{m.activities_category()}</Label>
					<Combobox
						id="rt-cat"
						bind:value={categoryId}
						options={categoryOptions}
						placeholder={m.common_uncategorized()}
						searchPlaceholder={m.filter_search_categories()}
						class="w-full"
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="rt-est">{m.routines_estimated_minutes()}</Label>
					<Input
						id="rt-est"
						name="estimatedMinutes"
						type="number"
						min={1}
						max={360}
						required
						bind:value={estimatedMinutes}
					/>
				</div>
			</div>

			<div class="space-y-2">
				<div class="flex items-center justify-between gap-2">
					<Label for="rt-group">
						{m.routines_session_group()} ({m.common_optional()})
					</Label>
					<span class="text-xs text-muted-foreground">{m.routines_groups_multi_hint()}</span>
				</div>

				{#if selectedGroups.length > 0}
					<div class="flex flex-wrap gap-1.5">
						{#each selectedGroups as grp (grp.id)}
							<Badge variant="secondary" class="gap-1 pr-1.5 font-normal">
								{#if grp.categoryName}
									<span class="size-1.5 rounded-full {getCategoryColor(grp.categoryColor).dotClass}"
									></span>
								{/if}
								<span>{grp.name}</span>
								<button
									type="button"
									onclick={() => removeGroup(grp.id)}
									class="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
									aria-label={m.routines_remove_from_group_aria({ name: grp.name })}
								>
									<X class="size-3" />
								</button>
							</Badge>
						{/each}
					</div>
				{:else}
					<p class="text-xs text-muted-foreground">
						{m.routines_standalone_hint()}
					</p>
				{/if}

				<Combobox
					id="rt-group"
					bind:value={groupPickerValue}
					options={addGroupOptions}
					placeholder={selectedGroups.length > 0
						? m.routines_add_another_group()
						: m.routines_add_to_group()}
					searchPlaceholder={m.filter_search_groups()}
					class="w-full"
					onValueChange={handlePickGroup}
				/>

				{#if showNewGroupInput}
					<div class="flex items-center gap-2 pt-1">
						<Input
							id="rt-new-group"
							name="newGroupName"
							maxlength={80}
							bind:value={newGroupName}
							placeholder={m.routines_new_group_placeholder()}
						/>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							onclick={() => {
								showNewGroupInput = false;
								newGroupName = '';
							}}
							aria-label={m.routines_cancel_new_group_aria()}
						>
							<X class="size-4" />
						</Button>
					</div>
				{/if}
			</div>

			<div class="grid grid-cols-3 gap-3">
				<div class="space-y-1.5">
					<Label for="rt-focus">{m.focus_level()}</Label>
					<Select.Root type="single" bind:value={focusLevel}>
						<Select.Trigger id="rt-focus" class="w-full">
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
					<Label for="rt-slot">{m.time_slot()}</Label>
					<Select.Root type="single" bind:value={timeSlot}>
						<Select.Trigger id="rt-slot" class="w-full">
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
					<Label for="rt-time">{m.preferred_time()}</Label>
					<TimePicker
						id="rt-time"
						name="preferredTime"
						bind:value={preferredTime}
						placeholder={m.common_optional()}
						class="w-full"
					/>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="rt-tags">{m.activities_tags_optional({ optional: m.common_optional() })}</Label>
				<TagPicker
					id="rt-tags"
					name="tagNames"
					availableTags={tags}
					bind:selectedNames={tagNames}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="rt-desc">{m.common_description()} ({m.common_optional()})</Label>
				<Textarea
					id="rt-desc"
					name="description"
					rows={2}
					maxlength={500}
					bind:value={description}
				/>
			</div>

			<div class="space-y-2 rounded-xl border p-3">
				<Label>{m.routines_recurrence()}</Label>
				<div
					role="radiogroup"
					tabindex={-1}
					aria-label={m.routines_recurrence()}
					onkeydown={(e) =>
						handleRovingRadioKeydown(
							e,
							['DAYS_INTERVAL', 'WEEKLY_DAYS', 'MONTHLY_DATE'] as const,
							recurrenceType,
							(next) => (recurrenceType = next),
							(val) =>
								val === 'DAYS_INTERVAL'
									? intervalBtnEl
									: val === 'WEEKLY_DAYS'
										? weeklyBtnEl
										: monthlyBtnEl
						)}
					class="grid grid-cols-3 gap-1.5"
				>
					<Button
						bind:ref={intervalBtnEl}
						type="button"
						role="radio"
						aria-checked={recurrenceType === 'DAYS_INTERVAL'}
						tabindex={recurrenceType === 'DAYS_INTERVAL' ? 0 : -1}
						variant={recurrenceType === 'DAYS_INTERVAL' ? 'default' : 'outline'}
						size="sm"
						onclick={() => (recurrenceType = 'DAYS_INTERVAL')}
					>
						{m.routines_recurrence_interval()}
					</Button>
					<Button
						bind:ref={weeklyBtnEl}
						type="button"
						role="radio"
						aria-checked={recurrenceType === 'WEEKLY_DAYS'}
						tabindex={recurrenceType === 'WEEKLY_DAYS' ? 0 : -1}
						variant={recurrenceType === 'WEEKLY_DAYS' ? 'default' : 'outline'}
						size="sm"
						onclick={() => (recurrenceType = 'WEEKLY_DAYS')}
					>
						{m.routines_recurrence_weekly()}
					</Button>
					<Button
						bind:ref={monthlyBtnEl}
						type="button"
						role="radio"
						aria-checked={recurrenceType === 'MONTHLY_DATE'}
						tabindex={recurrenceType === 'MONTHLY_DATE' ? 0 : -1}
						variant={recurrenceType === 'MONTHLY_DATE' ? 'default' : 'outline'}
						size="sm"
						onclick={() => (recurrenceType = 'MONTHLY_DATE')}
					>
						{m.routines_recurrence_monthly()}
					</Button>
				</div>

				{#if recurrenceType === 'DAYS_INTERVAL'}
					<div class="space-y-1 pt-1">
						<Label for="rt-freq" class="text-sm text-muted-foreground">
							{m.routines_frequency_days()}
						</Label>
						<Input
							id="rt-freq"
							name="frequencyDays"
							type="number"
							min={1}
							max={365}
							required
							bind:value={frequencyDays}
						/>
					</div>
				{:else if recurrenceType === 'MONTHLY_DATE'}
					<div class="space-y-1 pt-1">
						<Label for="rt-month-day" class="text-sm text-muted-foreground">
							{m.routines_day_of_month_label()}
						</Label>
						<Input
							id="rt-month-day"
							type="number"
							min={1}
							max={31}
							required
							bind:value={targetDayOfMonth}
						/>
						<p class="text-xs text-muted-foreground">{m.routines_day_of_month_hint()}</p>
					</div>
				{:else}
					<div class="space-y-1.5 pt-1">
						<Label class="text-sm text-muted-foreground">{m.routines_weekdays()}</Label>
						<div class="flex flex-wrap gap-1.5">
							{#each WEEKDAYS as day (day.id)}
								{@const active = selectedWeekdays.includes(day.id)}
								<Button
									type="button"
									size="sm"
									variant={active ? 'default' : 'outline'}
									onclick={() => toggleWeekday(day.id)}
								>
									{day.label}
								</Button>
							{/each}
						</div>
					</div>
				{/if}
			</div>

			<div class="space-y-2 rounded-xl border p-3">
				<Label>{m.routines_checklist()}</Label>
				{#if checklistItems.length > 0}
					<div class="space-y-1.5">
						{#each checklistItems as item, idx (idx)}
							<div class="flex items-center gap-1.5">
								<Input
									value={item}
									oninput={(e) => {
										const copy = [...checklistItems];
										copy[idx] = e.currentTarget.value;
										checklistItems = copy;
									}}
								/>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									disabled={idx === 0}
									onclick={() => moveStep(idx, -1)}
								>
									<ArrowUp class="size-3.5" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									disabled={idx === checklistItems.length - 1}
									onclick={() => moveStep(idx, 1)}
								>
									<ArrowDown class="size-3.5" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									class="text-muted-foreground hover:text-destructive"
									onclick={() => removeStep(idx)}
								>
									<Trash2 class="size-3.5" />
								</Button>
							</div>
						{/each}
					</div>
				{/if}

				<div class="flex items-center gap-1.5 pt-1">
					<Input
						bind:value={newStepText}
						placeholder={m.routines_checklist_placeholder()}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								addChecklistStep();
							}
						}}
					/>
					<Button type="button" variant="outline" size="sm" onclick={addChecklistStep}>
						<Plus class="size-3.5" />
						{m.routines_checklist_add()}
					</Button>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="rt-act">{m.routines_linked_activity()} ({m.common_optional()})</Label>
				<input
					type="hidden"
					name="activityId"
					value={activityId === '__none__' ? '' : activityId}
				/>
				<Combobox
					id="rt-act"
					bind:value={activityId}
					options={activityOptions}
					placeholder={m.common_none()}
					searchPlaceholder={m.tomorrow_search_activities()}
					class="w-full"
				/>
				<p class="text-xs text-muted-foreground">
					{m.routines_linked_activity_hint()}
				</p>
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
