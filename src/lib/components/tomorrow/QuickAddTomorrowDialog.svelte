<script lang="ts">
	import { enhance } from '$app/forms';
	import ListTodo from '@lucide/svelte/icons/list-todo';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import { handleRovingRadioKeydown, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { TIME_SLOTS, TIME_SLOT_META, type FocusLevel, type TimeSlot } from '#lib/ui/focus.js';
	import * as m from '#lib/paraglide/messages.js';

	export type QuickAddMode = 'TODO' | 'WORK_BLOCK' | 'EVENT';

	interface Props {
		open: boolean;
		initialMode?: QuickAddMode;
		tomorrowStr: string;
		activities: Array<{
			id: string;
			name: string;
			categoryName: string | null;
			categoryColor: string;
			focusLevel: FocusLevel;
			defaultEstimatedMinutes: number | null;
		}>;
		categories: Array<{
			id: string;
			name: string;
			color: string;
		}>;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		initialMode = 'TODO',
		tomorrowStr,
		activities,
		categories,
		onClose
	}: Props = $props();

	let mode = $state<QuickAddMode>('TODO');
	let activityId = $state('');
	let categoryId = $state('__none__');
	let title = $state('');
	let durationMinutes = $state('45');
	let startTime = $state('');
	let timeSlot = $state<TimeSlot>('FLEXIBLE');
	let notes = $state('');
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let workBtnEl = $state<HTMLButtonElement | null>(null);
	let todoBtnEl = $state<HTMLButtonElement | null>(null);
	let eventBtnEl = $state<HTMLButtonElement | null>(null);

	const MODE_OPTIONS: readonly QuickAddMode[] = ['WORK_BLOCK', 'TODO', 'EVENT'];

	function getModeButton(target: QuickAddMode): HTMLButtonElement | null {
		if (target === 'WORK_BLOCK') return workBtnEl;
		if (target === 'TODO') return todoBtnEl;
		return eventBtnEl;
	}

	function selectMode(next: QuickAddMode) {
		mode = next;
		durationMinutes =
			next === 'WORK_BLOCK'
				? defaultDurationForActivity(activityId, '60')
				: next === 'TODO'
					? defaultDurationForActivity(activityId, '45')
					: '30';
	}

	let activityOptions = $derived<ComboboxOption[]>(
		activities.map((a) => ({
			value: a.id,
			label: a.name,
			dotClass: getCategoryColor(a.categoryColor).dotClass,
			keywords: a.categoryName ? [a.categoryName] : undefined
		}))
	);

	let categoryOptions = $derived<ComboboxOption[]>([
		{ value: '__none__', label: m.common_none() },
		...categories.map((c) => ({
			value: c.id,
			label: c.name,
			dotClass: getCategoryColor(c.color).dotClass
		}))
	]);

	function defaultDurationForActivity(id: string, fallback: string): string {
		const found = activities.find((a) => a.id === id);
		return found?.defaultEstimatedMinutes ? String(found.defaultEstimatedMinutes) : fallback;
	}

	$effect(() => {
		if (open) {
			mode = initialMode;
			const firstId = activities[0]?.id ?? '';
			activityId = firstId;
			categoryId = '__none__';
			title = '';
			durationMinutes =
				initialMode === 'WORK_BLOCK'
					? defaultDurationForActivity(firstId, '60')
					: initialMode === 'TODO'
						? defaultDurationForActivity(firstId, '45')
						: '30';
			startTime = '';
			timeSlot = 'FLEXIBLE';
			notes = '';
		}
	});

	let formAction = $derived(mode === 'TODO' ? '?/createTomorrowTodo' : '?/createTomorrowPlan');
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			queueMicrotask(() => getModeButton(mode)?.focus());
		}}
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="sm:max-w-lg"
	>
		<Dialog.Header>
			<Dialog.Title>{m.tomorrow_quick_add_title()}</Dialog.Title>
			<Dialog.Description>
				{m.tomorrow_quick_add_desc({ date: tomorrowStr })}
			</Dialog.Description>
		</Dialog.Header>

		<div
			role="radiogroup"
			tabindex={-1}
			aria-label={m.tomorrow_quick_add_item_type()}
			onkeydown={(e) => handleRovingRadioKeydown(e, MODE_OPTIONS, mode, selectMode, getModeButton)}
			class="grid grid-cols-3 gap-2 pt-1"
		>
			<button
				bind:this={workBtnEl}
				type="button"
				role="radio"
				aria-checked={mode === 'WORK_BLOCK'}
				tabindex={mode === 'WORK_BLOCK' ? 0 : -1}
				onclick={() => selectMode('WORK_BLOCK')}
				class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center text-xs font-medium transition-colors {mode ===
				'WORK_BLOCK'
					? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
					: 'border-border hover:bg-muted/40'}"
			>
				<Briefcase class="size-4" />
				<span>{m.calendar_type_work_target()}</span>
			</button>

			<button
				bind:this={todoBtnEl}
				type="button"
				role="radio"
				aria-checked={mode === 'TODO'}
				tabindex={mode === 'TODO' ? 0 : -1}
				onclick={() => selectMode('TODO')}
				class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center text-xs font-medium transition-colors {mode ===
				'TODO'
					? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
					: 'border-border hover:bg-muted/40'}"
			>
				<ListTodo class="size-4" />
				<span>{m.calendar_type_todo()}</span>
			</button>

			<button
				bind:this={eventBtnEl}
				type="button"
				role="radio"
				aria-checked={mode === 'EVENT'}
				tabindex={mode === 'EVENT' ? 0 : -1}
				onclick={() => selectMode('EVENT')}
				class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center text-xs font-medium transition-colors {mode ===
				'EVENT'
					? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
					: 'border-border hover:bg-muted/40'}"
			>
				<CalendarClock class="size-4" />
				<span>{m.calendar_type_event()}</span>
			</button>
		</div>

		<form
			bind:this={formEl}
			method="POST"
			action={formAction}
			use:enhance={() => {
				submitting = true;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success(
							mode === 'TODO'
								? m.tomorrow_quick_add_todo_toast()
								: mode === 'WORK_BLOCK'
									? m.tomorrow_quick_add_block_toast()
									: m.tomorrow_quick_add_event_toast()
						);
						onClose();
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.tomorrow_quick_add_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-1"
		>
			<input type="hidden" name="date" value={tomorrowStr} />
			<input
				type="hidden"
				name="itemType"
				value={mode === 'WORK_BLOCK' ? 'WORK_TARGET' : 'EVENT'}
			/>
			<input type="hidden" name="activityId" value={mode === 'EVENT' ? '' : activityId} />
			<input
				type="hidden"
				name="categoryId"
				value={mode === 'EVENT' && categoryId !== '__none__' ? categoryId : ''}
			/>
			<input type="hidden" name="timeSlot" value={timeSlot} />

			{#if mode === 'TODO' || mode === 'WORK_BLOCK'}
				<div class="space-y-1.5">
					<Label for="qa-activity">{m.tomorrow_activity_label()}</Label>
					{#if activities.length === 0}
						<p class="text-xs text-muted-foreground">
							{m.tomorrow_create_activity_first()}
						</p>
					{:else}
						<Combobox
							id="qa-activity"
							bind:value={activityId}
							options={activityOptions}
							placeholder={m.tomorrow_select_activity()}
							searchPlaceholder={m.tomorrow_search_activities()}
							class="w-full"
						/>
					{/if}
				</div>
			{/if}

			{#if mode !== 'WORK_BLOCK'}
				<div class="space-y-1.5">
					<Label for="qa-title">{m.common_title()}</Label>
					<Input
						id="qa-title"
						name="title"
						required
						maxlength={180}
						bind:value={title}
						placeholder={mode === 'TODO'
							? m.tomorrow_quick_add_todo_placeholder()
							: m.tomorrow_quick_add_event_placeholder()}
					/>
				</div>
			{/if}

			{#if mode === 'EVENT' && categories.length > 0}
				<div class="space-y-1.5">
					<Label for="qa-category">
						{m.tomorrow_category_optional({ optional: m.common_optional() })}
					</Label>
					<Combobox
						id="qa-category"
						bind:value={categoryId}
						options={categoryOptions}
						placeholder={m.common_none()}
						searchPlaceholder={m.filter_search_categories()}
						class="w-full"
					/>
				</div>
			{/if}

			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<Label for="qa-est">
						{mode === 'WORK_BLOCK'
							? m.tomorrow_duration_required()
							: m.tomorrow_duration_optional()}
					</Label>
					<Input
						id="qa-est"
						name="estimatedMinutes"
						type="number"
						min={1}
						max={720}
						required={mode === 'WORK_BLOCK'}
						placeholder="e.g. 60"
						bind:value={durationMinutes}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="qa-time">{m.calendar_start_time()}</Label>
					<TimePicker
						id="qa-time"
						name="startTime"
						bind:value={startTime}
						placeholder="HH:MM"
						class="w-full"
					/>
				</div>
			</div>

			{#if mode === 'TODO'}
				<div class="space-y-1.5">
					<Label for="qa-slot">{m.time_slot()}</Label>
					<Select.Root type="single" bind:value={timeSlot}>
						<Select.Trigger id="qa-slot" class="w-full">
							<span data-slot="select-value">{TIME_SLOT_META[timeSlot].label}</span>
						</Select.Trigger>
						<Select.Content>
							{#each TIME_SLOTS as slot (slot)}
								<Select.Item value={slot} label={TIME_SLOT_META[slot].label} />
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
			{/if}

			<div class="space-y-1.5">
				<Label for="qa-notes">{m.common_notes()} ({m.common_optional()})</Label>
				<Textarea
					id="qa-notes"
					name="notes"
					rows={2}
					maxlength={500}
					bind:value={notes}
					placeholder={m.tomorrow_quick_add_notes_placeholder()}
				/>
			</div>

			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
				<Button
					type="submit"
					disabled={submitting || ((mode === 'TODO' || mode === 'WORK_BLOCK') && !activityId)}
				>
					{m.tomorrow_add_btn()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
