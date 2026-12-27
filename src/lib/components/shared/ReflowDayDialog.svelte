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
		computeDayReflowSchedule,
		parseHmToMinutes,
		toDayCycleOffset,
		type SchedulableItem,
		type ScheduleTimeChange
	} from '#lib/domain/schedule-reorder.js';
	import { focusInputAfterOpen, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		description: string;
		items: readonly SchedulableItem[];
		defaultStartTime: string;
		rolloverMinutes?: number;
		onSubmit: (changes: ScheduleTimeChange[]) => void | Promise<void>;
		onClose: () => void;
	}

	let {
		open,
		description,
		items,
		defaultStartTime,
		rolloverMinutes = 0,
		onSubmit,
		onClose
	}: Props = $props();

	let startTime = $state('');
	let packGaps = $state(true);
	const fixedRowIds = new SvelteSet<string>();
	let inputRef = $state<HTMLInputElement | null>(null);
	let formEl = $state<HTMLFormElement | undefined>(undefined);

	$effect(() => {
		if (!open) return;
		startTime = defaultStartTime;
		packGaps = true;
		fixedRowIds.clear();
		for (const item of items) {
			if (item.isFixedByDefault) {
				fixedRowIds.add(item.rowId);
			}
		}
	});

	let scheduledItems = $derived(
		items
			.filter((i) => i.time !== null && parseHmToMinutes(i.time) !== null)
			.sort(
				(a, b) =>
					toDayCycleOffset(a.time!, rolloverMinutes) - toDayCycleOffset(b.time!, rolloverMinutes)
			)
	);

	let hasValidTime = $derived(parseHmToMinutes(startTime) !== null);

	let previewChanges = $derived(
		hasValidTime
			? computeDayReflowSchedule(scheduledItems, startTime, {
					fixedRowIds,
					rolloverMinutes,
					mode: packGaps ? 'pack' : 'ripple'
				})
			: []
	);

	let shiftedByRowId = $derived.by(() => {
		const map: Record<string, string> = {};
		for (const change of previewChanges) {
			if (change.newTime) {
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
		if (previewChanges.length === 0) {
			onClose();
			return;
		}
		void onSubmit(previewChanges);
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
		class="sm:max-w-lg"
	>
		<Dialog.Header class="min-w-0">
			<Dialog.Title>{m.schedule_reflow_title()}</Dialog.Title>
			<Dialog.Description class="min-w-0 break-words">{description}</Dialog.Description>
		</Dialog.Header>

		<form bind:this={formEl} onsubmit={handleFormSubmit} class="min-w-0 space-y-4">
			<div class="flex flex-wrap items-end justify-between gap-3">
				<div class="min-w-36 flex-1 space-y-1.5">
					<Label>{m.schedule_reflow_start_label()}</Label>
					<TimePicker bind:inputRef bind:value={startTime} class="w-full" />
				</div>

				<label
					class="flex h-8 cursor-pointer items-center gap-2 pb-0.5 text-sm font-medium select-none"
				>
					<Switch bind:checked={packGaps} />
					<span>{m.schedule_pack_gaps_toggle()}</span>
				</label>
			</div>

			<div class="min-w-0 space-y-2 rounded-xl border bg-muted/20 p-3">
				<div class="flex items-center justify-between gap-2">
					<p class="text-xs text-muted-foreground">{m.schedule_cascade_hint()}</p>
					{#if shiftedCount > 0}
						<Badge variant="secondary" class="shrink-0 tabular-nums">
							{m.schedule_cascade_shifted_count({ count: String(shiftedCount) })}
						</Badge>
					{/if}
				</div>

				<div class="max-h-56 min-w-0 space-y-1 overflow-y-auto pr-1">
					{#each scheduledItems as item (item.rowId)}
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

				{#if hasValidTime && shiftedCount === 0}
					<p class="text-center text-xs text-muted-foreground">
						{m.schedule_reflow_no_changes()}
					</p>
				{/if}
			</div>

			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
				<Button type="submit" disabled={!hasValidTime || shiftedCount === 0}>
					{m.schedule_reflow_apply()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
