<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import ListTodo from '@lucide/svelte/icons/list-todo';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import DatePicker from '#lib/components/shared/DatePicker.svelte';
	import DurationCalibrationHint from '#lib/components/shared/DurationCalibrationHint.svelte';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import { computeDurationCalibrationFromSummary } from '#lib/domain/calibration.js';
	import { handleRovingRadioKeydown, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { TIME_SLOTS, TIME_SLOT_META, type TimeSlot } from '#lib/ui/focus.js';
	import type { DailyPlanType, TodoPriority } from '#lib/server/db/schema.js';
	import * as m from '#lib/paraglide/messages.js';

	export interface PlanItemFormData {
		id?: string;
		date: string;
		title: string;
		itemType: DailyPlanType;
		plannedMinutes?: number | null;
		activityId?: string | null;
		categoryId?: string | null;
		startTime?: string | null;
		notes?: string | null;
	}

	export type PlanItemDialogMode = 'WORK_BLOCK' | 'TODO' | 'EVENT';

	interface Props {
		open: boolean;
		defaultDate: string;
		defaultStartTime?: string;
		defaultMode?: PlanItemDialogMode;
		lockDate?: boolean;
		dialogTitle?: string;
		dialogDescription?: string;
		submitLabel?: string;
		notesPlaceholder?: string;
		toasts?: {
			todoCreated?: string;
			blockCreated?: string;
			eventCreated?: string;
			saveError?: string;
		};
		activities: Array<{
			id: string;
			name: string;
			categoryName?: string | null;
			categoryColor?: string;
			defaultEstimatedMinutes?: number | null;
			historicalAvgMinutes?: number | null;
			historicalSampleCount?: number;
		}>;
		categories: Array<{
			id: string;
			name: string;
			color: string;
		}>;
		editing?: PlanItemFormData | null;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		defaultDate,
		defaultStartTime = '',
		defaultMode = 'WORK_BLOCK',
		lockDate = false,
		dialogTitle,
		dialogDescription,
		submitLabel,
		notesPlaceholder,
		toasts,
		activities,
		categories,
		editing = null,
		onClose
	}: Props = $props();

	let date = $state('');
	let mode = $state<PlanItemDialogMode>('WORK_BLOCK');
	let title = $state('');
	let durationMinutes = $state('60');
	let activityId = $state('');
	let categoryId = $state('__none__');
	let startTime = $state('');
	let timeSlot = $state<TimeSlot>('FLEXIBLE');
	let priority = $state<TodoPriority>('NORMAL');
	let dueDate = $state('');
	let notes = $state('');

	const PRIORITY_LABELS = $derived<Record<TodoPriority, string>>({
		LOW: m.todos_priority_low(),
		NORMAL: m.todos_priority_normal(),
		HIGH: m.todos_priority_high()
	});
	let submitting = $state(false);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let titleInputEl = $state<HTMLInputElement | null>(null);
	let durationInputEl = $state<HTMLInputElement | null>(null);
	let workBtnEl = $state<HTMLButtonElement | null>(null);
	let todoBtnEl = $state<HTMLButtonElement | null>(null);
	let eventBtnEl = $state<HTMLButtonElement | null>(null);

	let modeOptions = $derived<readonly PlanItemDialogMode[]>(
		editing?.id ? ['WORK_BLOCK', 'EVENT'] : ['WORK_BLOCK', 'TODO', 'EVENT']
	);

	function getModeButton(target: PlanItemDialogMode): HTMLButtonElement | null {
		if (target === 'WORK_BLOCK') return workBtnEl;
		if (target === 'TODO') return todoBtnEl;
		return eventBtnEl;
	}

	function selectMode(next: PlanItemDialogMode) {
		mode = next;
		if (next === 'WORK_BLOCK' && !durationMinutes) {
			durationMinutes = defaultDurationForActivity(activityId, '60');
		} else if (next === 'TODO') {
			durationMinutes = defaultDurationForActivity(activityId, '45');
		} else if (next === 'EVENT' && !editing?.id) {
			durationMinutes = '30';
		}
	}

	let activityOptions = $derived<ComboboxOption[]>(
		activities.map((act) => ({
			value: act.id,
			label: act.name,
			dotClass: act.categoryColor ? getCategoryColor(act.categoryColor).dotClass : undefined,
			keywords: act.categoryName ? [act.categoryName] : undefined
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

	let activeCalibration = $derived.by(() => {
		if (mode === 'EVENT' || !activityId) return null;
		const act = activities.find((a) => a.id === activityId);
		if (!act || !act.historicalSampleCount || !act.historicalAvgMinutes) return null;
		const rawCur = String(durationMinutes ?? '').trim();
		const curNum = rawCur ? Math.round(Number(rawCur)) : null;
		return computeDurationCalibrationFromSummary({
			sampleCount: act.historicalSampleCount,
			averageMinutes: act.historicalAvgMinutes,
			estimatedMinutes: curNum && Number.isFinite(curNum) && curNum > 0 ? curNum : null,
			minSamples: 3,
			minDeltaMinutes: 5,
			maxMinutes: 720
		});
	});

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			if (editing) {
				date = editing.date;
				mode = editing.itemType === 'WORK_TARGET' ? 'WORK_BLOCK' : 'EVENT';
				title = editing.title;
				durationMinutes = editing.plannedMinutes ? String(editing.plannedMinutes) : '';
				activityId = editing.activityId || activities[0]?.id || '';
				categoryId = editing.categoryId || '__none__';
				startTime = editing.startTime ?? '';
				timeSlot = 'FLEXIBLE';
				notes = editing.notes ?? '';
			} else {
				const firstId = activities[0]?.id ?? '';
				date = defaultDate;
				mode = defaultMode;
				title = '';
				activityId = firstId;
				categoryId = '__none__';
				durationMinutes =
					defaultMode === 'EVENT'
						? '30'
						: defaultDurationForActivity(firstId, defaultMode === 'TODO' ? '45' : '60');
				startTime = defaultStartTime;
				timeSlot = 'FLEXIBLE';
				priority = 'NORMAL';
				dueDate = '';
				notes = '';
			}
		}
		wasOpen = open;
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (submitting) return;
		submitting = true;
		try {
			const rawMinutes = String(durationMinutes ?? '').trim();
			const parsedMinutes = rawMinutes ? Math.round(Number(rawMinutes)) : null;
			const safeMinutes =
				parsedMinutes && Number.isFinite(parsedMinutes) && parsedMinutes > 0 ? parsedMinutes : null;

			let url: string;
			let method: 'POST' | 'PATCH';
			let payload: Record<string, unknown>;

			if (editing?.id) {
				url = `/api/plan-items/${editing.id}`;
				method = 'PATCH';
				payload = {
					date,
					title: mode === 'WORK_BLOCK' ? '' : title.trim(),
					itemType: mode === 'WORK_BLOCK' ? 'WORK_TARGET' : 'EVENT',
					plannedMinutes: safeMinutes,
					activityId: mode === 'WORK_BLOCK' ? activityId || null : null,
					categoryId: mode === 'EVENT' && categoryId !== '__none__' ? categoryId : null,
					startTime: startTime.trim() || null,
					notes: notes.trim() || null
				};
			} else if (mode === 'TODO') {
				url = '/api/todos';
				method = 'POST';
				payload = {
					activityId,
					title: title.trim(),
					notes: notes.trim() || null,
					priority,
					estimatedMinutes: safeMinutes,
					plannedDate: date || null,
					dueDate: dueDate || null,
					timeSlot,
					preferredTime: startTime.trim() || null
				};
			} else {
				url = '/api/plan-items';
				method = 'POST';
				payload = {
					date,
					title: mode === 'WORK_BLOCK' ? '' : title.trim(),
					itemType: mode === 'WORK_BLOCK' ? 'WORK_TARGET' : 'EVENT',
					plannedMinutes: safeMinutes,
					activityId: mode === 'WORK_BLOCK' ? activityId || null : null,
					categoryId: mode === 'EVENT' && categoryId !== '__none__' ? categoryId : null,
					startTime: startTime.trim() || null,
					notes: notes.trim() || null
				};
			}

			const res = await fetch(url, {
				method,
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});

			if (res.ok) {
				toast.success(
					editing?.id
						? m.calendar_plan_updated_toast()
						: mode === 'TODO'
							? (toasts?.todoCreated ?? m.calendar_plan_todo_toast())
							: mode === 'WORK_BLOCK'
								? (toasts?.blockCreated ?? m.calendar_plan_block_toast())
								: (toasts?.eventCreated ?? m.calendar_plan_event_toast())
				);
				onClose();
				await invalidateAll();
			} else {
				const err = await res.json().catch(() => ({}));
				toast.error(String(err.error ?? toasts?.saveError ?? m.calendar_plan_save_error()));
			}
		} catch {
			toast.error(toasts?.saveError ?? m.calendar_plan_save_error());
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			queueMicrotask(() => {
				if (editing) {
					if (mode === 'WORK_BLOCK') {
						durationInputEl?.focus();
						durationInputEl?.select();
					} else {
						titleInputEl?.focus();
					}
				} else {
					getModeButton(mode)?.focus();
				}
			});
		}}
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="sm:max-w-lg"
	>
		<Dialog.Header>
			<Dialog.Title>
				{dialogTitle ?? (editing?.id ? m.calendar_edit_item() : m.calendar_new_item())}
			</Dialog.Title>
			{#if dialogDescription}
				<Dialog.Description>{dialogDescription}</Dialog.Description>
			{/if}
		</Dialog.Header>

		<form bind:this={formEl} onsubmit={handleSubmit} class="space-y-4 pt-2">
			<div
				role="radiogroup"
				tabindex={-1}
				aria-label={m.tomorrow_quick_add_item_type()}
				onkeydown={(e) => handleRovingRadioKeydown(e, modeOptions, mode, selectMode, getModeButton)}
				class="grid gap-2 {editing?.id ? 'grid-cols-2' : 'grid-cols-3'}"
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

				{#if !editing?.id}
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
				{/if}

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

			{#if mode === 'WORK_BLOCK' || mode === 'TODO'}
				<div class="space-y-1.5">
					<Label for="plan-act">{m.tomorrow_activity_label()}</Label>
					{#if activities.length === 0}
						<p class="text-xs text-muted-foreground">
							{m.tomorrow_create_activity_first()}
						</p>
					{:else}
						<Combobox
							id="plan-act"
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
					<Label for="plan-title">{m.common_title()}</Label>
					<Input
						bind:ref={titleInputEl}
						id="plan-title"
						name="title"
						required
						maxlength={140}
						bind:value={title}
						placeholder={mode === 'TODO'
							? m.calendar_plan_todo_placeholder()
							: m.calendar_plan_event_placeholder()}
					/>
				</div>
			{/if}

			{#if mode === 'EVENT' && categories.length > 0}
				<div class="space-y-1.5">
					<Label for="plan-cat">
						{m.tomorrow_category_optional({ optional: m.common_optional() })}
					</Label>
					<Combobox
						id="plan-cat"
						bind:value={categoryId}
						options={categoryOptions}
						placeholder={m.common_none()}
						searchPlaceholder={m.filter_search_categories()}
						class="w-full"
					/>
				</div>
			{/if}

			<div class="grid gap-3 {lockDate ? 'grid-cols-2' : 'grid-cols-3'}">
				{#if !lockDate}
					<div class="space-y-1.5">
						<Label for="plan-date">{m.common_date()}</Label>
						<DatePicker
							id="plan-date"
							name="date"
							bind:value={date}
							clearable={false}
							class="w-full"
						/>
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label for="plan-duration">
						{mode === 'WORK_BLOCK' ? m.picker_duration_label() : m.calendar_duration_optional()}
					</Label>
					<Input
						bind:ref={durationInputEl}
						id="plan-duration"
						type="number"
						min={1}
						max={720}
						required={mode === 'WORK_BLOCK'}
						placeholder={m.calendar_duration_placeholder()}
						bind:value={durationMinutes}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="plan-time">{m.calendar_start_time_short_opt()}</Label>
					<TimePicker
						id="plan-time"
						name="startTime"
						bind:value={startTime}
						placeholder="HH:MM"
						class="w-full"
					/>
				</div>
			</div>

			{#if activeCalibration}
				<DurationCalibrationHint
					calibration={activeCalibration}
					onApply={(mins) => (durationMinutes = String(mins))}
				/>
			{/if}

			{#if mode === 'TODO'}
				<div class="grid grid-cols-3 gap-3">
					<div class="space-y-1.5">
						<Label for="plan-slot">{m.time_slot()}</Label>
						<Select.Root type="single" bind:value={timeSlot}>
							<Select.Trigger id="plan-slot" class="w-full">
								<span data-slot="select-value">{TIME_SLOT_META[timeSlot].label}</span>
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
						<Label for="plan-priority">{m.todos_priority_label()}</Label>
						<Select.Root type="single" bind:value={priority}>
							<Select.Trigger id="plan-priority" class="w-full">
								<span data-slot="select-value">{PRIORITY_LABELS[priority]}</span>
							</Select.Trigger>
							<Select.Content>
								<Select.Group>
									<Select.Item value="HIGH" label={m.todos_priority_high()} />
									<Select.Item value="NORMAL" label={m.todos_priority_normal()} />
									<Select.Item value="LOW" label={m.todos_priority_low()} />
								</Select.Group>
							</Select.Content>
						</Select.Root>
					</div>

					<div class="space-y-1.5">
						<Label for="plan-due">{m.todos_due_date_label()}</Label>
						<DatePicker
							id="plan-due"
							bind:value={dueDate}
							placeholder={m.common_optional()}
							class="w-full"
						/>
					</div>
				</div>
			{/if}

			<div class="space-y-1.5">
				<Label for="plan-notes">{m.common_notes()} ({m.common_optional()})</Label>
				<Textarea
					id="plan-notes"
					name="notes"
					rows={2}
					maxlength={1000}
					bind:value={notes}
					placeholder={notesPlaceholder}
				/>
			</div>

			<Dialog.Footer class="pt-2">
				<Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
				<Button
					type="submit"
					disabled={submitting || ((mode === 'WORK_BLOCK' || mode === 'TODO') && !activityId)}
				>
					{submitLabel ?? (editing?.id ? m.common_save() : m.common_create())}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
