<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Lock from '@lucide/svelte/icons/lock';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import {
		computeCascadeSchedule,
		getCascadeCandidates,
		parseHmToMinutes,
		type SchedulableItem,
		type ScheduleTimeChange
	} from '#lib/domain/schedule-reorder.js';
	import { focusInputAfterOpen, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		label?: string;
		placeholder?: string;
		submitLabel?: string;
		value: string;
		cascadeItems?: readonly SchedulableItem[];
		cascadeTargetRowId?: string | null;
		rolloverMinutes?: number;
		onSubmit: () => void | Promise<void>;
		onSubmitCascade?: (changes: ScheduleTimeChange[]) => void | Promise<void>;
		onClose: () => void;
	}

	let {
		open,
		title,
		description,
		label,
		placeholder,
		submitLabel,
		value = $bindable(''),
		cascadeItems,
		cascadeTargetRowId = null,
		rolloverMinutes = 0,
		onSubmit,
		onSubmitCascade,
		onClose
	}: Props = $props();

	let inputRef = $state<HTMLInputElement | null>(null);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let cascadeEnabled = $state(false);
	let packGaps = $state(true);
	const fixedRowIds = new SvelteSet<string>();

	$effect(() => {
		if (!open) return;
		cascadeEnabled = false;
		packGaps = true;
		fixedRowIds.clear();
		if (cascadeItems) {
			for (const item of cascadeItems) {
				if (item.isFixedByDefault) {
					fixedRowIds.add(item.rowId);
				}
			}
		}
	});

	let hasValidTime = $derived(parseHmToMinutes(value) !== null);

	let candidates = $derived(
		cascadeItems && cascadeTargetRowId && hasValidTime
			? getCascadeCandidates(cascadeItems, cascadeTargetRowId, value, rolloverMinutes)
			: []
	);

	let previewChanges = $derived(
		cascadeEnabled && cascadeItems && cascadeTargetRowId && hasValidTime
			? computeCascadeSchedule(cascadeItems, cascadeTargetRowId, value, {
					fixedRowIds,
					rolloverMinutes,
					mode: packGaps ? 'pack' : 'ripple'
				})
			: []
	);

	let shiftedByRowId = $derived.by(() => {
		const map: Record<string, string> = {};
		for (const change of previewChanges) {
			if (change.rowId !== cascadeTargetRowId && change.newTime) {
				map[change.rowId] = change.newTime;
			}
		}
		return map;
	});

	let shiftedCount = $derived(Object.keys(shiftedByRowId).length);

	function toggleMovable(rowId: string, movable: boolean) {
		if (movable) {
			fixedRowIds.delete(rowId);
		} else {
			fixedRowIds.add(rowId);
		}
	}

	function handleFormSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (cascadeEnabled && onSubmitCascade && hasValidTime && previewChanges.length > 0) {
			void onSubmitCascade(previewChanges);
		} else {
			void onSubmit();
		}
	}
</script>

<Dialog.Root
	{open}
	onOpenChange={(isOpen) => {
		if (!isOpen) onClose();
	}}
>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			focusInputAfterOpen(() => inputRef, true);
		}}
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class={cascadeEnabled && candidates.length > 0 ? 'sm:max-w-lg' : 'sm:max-w-md'}
	>
		<Dialog.Header class="min-w-0">
			<Dialog.Title class="truncate">{title}</Dialog.Title>
			{#if description}
				<Dialog.Description class="min-w-0 break-words">{description}</Dialog.Description>
			{/if}
		</Dialog.Header>
		<form bind:this={formEl} onsubmit={handleFormSubmit} class="min-w-0 space-y-4">
			<div class="space-y-2 py-1">
				<Label>{label ?? m.picker_time_label()}</Label>
				<TimePicker
					bind:inputRef
					bind:value
					placeholder={placeholder ?? m.picker_time_placeholder()}
					class="w-full"
				/>
			</div>

			{#if onSubmitCascade && candidates.length > 0}
				<div class="min-w-0 space-y-2.5 rounded-xl border bg-muted/20 p-3">
					<div class="flex items-center justify-between gap-2">
						<label class="flex cursor-pointer items-center gap-2 text-sm font-medium select-none">
							<Switch bind:checked={cascadeEnabled} />
							<span>{m.schedule_cascade_toggle()}</span>
						</label>
						{#if cascadeEnabled && shiftedCount > 0}
							<Badge variant="secondary" class="shrink-0 tabular-nums">
								{m.schedule_cascade_shifted_count({ count: String(shiftedCount) })}
							</Badge>
						{/if}
					</div>

					{#if cascadeEnabled}
						<label
							class="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none"
						>
							<Switch bind:checked={packGaps} size="sm" />
							<span>{m.schedule_pack_gaps_toggle()}</span>
						</label>
						<p class="text-xs text-muted-foreground">
							{m.schedule_cascade_hint()}
						</p>
						<div class="max-h-44 min-w-0 space-y-1 overflow-y-auto pr-1">
							{#each candidates as item (item.rowId)}
								{@const isFixed = fixedRowIds.has(item.rowId)}
								{@const shiftedTo = shiftedByRowId[item.rowId]}
								<label
									class="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-muted/40"
								>
									<Checkbox
										checked={!isFixed}
										onCheckedChange={(v) => toggleMovable(item.rowId, Boolean(v))}
									/>
									<span class="min-w-0 flex-1 truncate {isFixed ? 'text-muted-foreground' : ''}">
										{item.title}
									</span>
									{#if isFixed}
										<span
											class="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums"
										>
											<Lock class="size-2.5" />
											{item.time}
										</span>
									{:else if shiftedTo}
										<span
											class="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-medium text-primary tabular-nums"
										>
											<span class="text-muted-foreground line-through">{item.time}</span>
											<ArrowRight class="size-2.5" />
											<span>{shiftedTo}</span>
										</span>
									{:else}
										<span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
											{item.time}
										</span>
									{/if}
								</label>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
				<Button type="submit">{submitLabel ?? m.picker_save_time()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
