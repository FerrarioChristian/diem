<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import Check from '@lucide/svelte/icons/check';
	import Timer from '@lucide/svelte/icons/timer';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Clock from '@lucide/svelte/icons/clock';
	import Link2 from '@lucide/svelte/icons/link-2';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { getCategoryColor } from '#lib/utils/colors.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/utils/focus.js';
	import { formatMinSec } from '#lib/utils/duration.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import { formatRecurrenceLabel } from '#lib/utils/i18n.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import type { RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		routine: RoutineView;
		actionPrefix?: string;
		showCategoryBadge?: boolean;
		selected?: boolean;
		onSelect?: () => void;
		onOpenTimer: (routine: RoutineView) => void;
		onEdit: (routine: RoutineView) => void;
		onDelete?: (routine: RoutineView) => void;
	}

	let {
		routine,
		actionPrefix = '',
		showCategoryBadge = false,
		selected = false,
		onSelect,
		onOpenTimer,
		onEdit,
		onDelete
	}: Props = $props();

	let focus = $derived(getFocusMeta(routine.focusLevel));
	let slotMeta = $derived(getTimeSlotMeta(routine.timeSlot));
	let categoryColor = $derived(getCategoryColor(routine.categoryColor));
	let activeTimer = $derived(routineTimer.getTimer(routine.id));

	let completeForm: HTMLFormElement | undefined = $state();
	let completing = $state(false);
	let postponeForm: HTMLFormElement | undefined = $state();
	let skipForm: HTMLFormElement | undefined = $state();
	let pullForm: HTMLFormElement | undefined = $state();
	let postponeUntilDate = $state('');
	let postponeDialogOpen = $state(false);

	function submitPostpone(untilDate = '') {
		postponeUntilDate = untilDate;
		queueMicrotask(() => postponeForm?.requestSubmit());
	}

	async function handleUndoLast() {
		const ok = await postJson(`/api/routines/${routine.id}/undo`);
		if (ok) {
			toast(m.routines_undid_last_toast({ name: routine.name }));
			const { invalidateAll } = await import('$app/navigation');
			await invalidateAll();
		} else {
			toast.error(m.routines_undo_error());
		}
	}
</script>

<form
	bind:this={postponeForm}
	method="POST"
	action="{actionPrefix}?/postpone"
	class="hidden"
	use:enhance={() => {
		const routineId = routine.id;
		const routineName = routine.name;
		const targetDate = postponeUntilDate;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				postponeDialogOpen = false;
				toastWithUndo(
					targetDate
						? m.routines_postponed_date_toast({ name: routineName, date: targetDate })
						: m.routines_postponed_tomorrow_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_today_toast({ name: routineName }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={routine.id} />
	{#if postponeUntilDate}
		<input type="hidden" name="untilDate" value={postponeUntilDate} />
	{/if}
</form>

<form
	bind:this={skipForm}
	method="POST"
	action="{actionPrefix}?/skip"
	class="hidden"
	use:enhance={() => {
		const routineId = routine.id;
		const routineName = routine.name;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.routines_skipped_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/clear-schedule`),
					{ undoSuccessMessage: m.common_restored_toast({ title: routineName }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={routine.id} />
</form>

<form
	bind:this={pullForm}
	method="POST"
	action="{actionPrefix}?/pullToToday"
	class="hidden"
	use:enhance={() => {
		const routineId = routine.id;
		const routineName = routine.name;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.routines_pulled_today_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: routineName }) }
				);
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={routine.id} />
</form>

<ContextMenu.Root>
	<ContextMenu.Trigger>
		{#snippet child({ props })}
			<div
				{...props}
				data-shortcut-row={routine.id}
				data-selected={selected ? 'true' : undefined}
				onclick={() => onSelect?.()}
				class="group -mx-2 flex flex-wrap items-center justify-between gap-3 px-2 py-3 transition-colors hover:bg-muted/20 {SHORTCUT_ROW_CLASS}"
			>
				<div class="flex min-w-0 flex-1 items-start gap-3">
					<form
						bind:this={completeForm}
						method="POST"
						action="{actionPrefix}?/complete"
						use:enhance={({ cancel }) => {
							if (completing) {
								cancel();
								return;
							}
							completing = true;
							const routineId = routine.id;
							const routineName = routine.name;
							return async ({ result, update }) => {
								try {
									if (result.type === 'success') {
										toastWithUndo(
											m.routines_completed_toast({ name: routineName }),
											() => postJson(`/api/routines/${routineId}/undo`),
											{ undoSuccessMessage: m.routines_undid_toast({ name: routineName }) }
										);
									}
									await update();
								} finally {
									completing = false;
								}
							};
						}}
					>
						<input type="hidden" name="id" value={routine.id} />
						<Button
							type="submit"
							disabled={completing}
							variant="outline"
							size="icon-sm"
							class="mt-0.5 rounded-full border-emerald-500/40 text-emerald-600 hover:bg-emerald-500 hover:text-white dark:text-emerald-400"
							aria-label={m.routines_quick_complete()}
						>
							<Check class="size-4" />
						</Button>
					</form>

					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-2">
							<span class="size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
							></span>
							<a href="/routines/{routine.id}" class="text-sm font-medium hover:underline">
								{routine.name}
							</a>

							{#if showCategoryBadge && routine.categoryName}
								<Badge variant="outline" class="gap-1.5 font-normal {categoryColor.badgeClass}">
									<span class="size-1.5 rounded-full {categoryColor.dotClass}"></span>
									{routine.categoryName}
								</Badge>
							{/if}

							{#if routine.isPulledEarly}
								<Badge variant="secondary">{m.routines_pulled_early()}</Badge>
							{:else if routine.status === 'OVERDUE'}
								<Badge
									variant="outline"
									class="border-amber-400/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
								>
									{m.routines_status_overdue({ days: String(routine.daysOverdue) })}
								</Badge>
							{:else if routine.status === 'DUE_TODAY'}
								<Badge
									variant="outline"
									class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
								>
									{m.routines_status_due_today()}
								</Badge>
							{/if}

							{#if routine.preferredTime}
								<Badge variant="outline" class="font-mono font-normal tabular-nums">
									{routine.preferredTime}
								</Badge>
							{:else if routine.timeSlot !== 'FLEXIBLE'}
								<Badge variant="outline" class="font-normal text-muted-foreground">
									{slotMeta.label}
								</Badge>
							{/if}
						</div>

						{#if routine.description}
							<p class="text-sm text-muted-foreground">{routine.description}</p>
						{/if}

						{#if routine.checklistItems.length > 0}
							<div class="flex flex-wrap gap-1.5 pt-0.5">
								{#each routine.checklistItems as item (item.id)}
									<span class="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
										{item.label}
									</span>
								{/each}
							</div>
						{/if}

						<div class="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-muted-foreground">
							<span class="inline-flex items-center gap-1 font-mono tabular-nums">
								<Clock class="size-3.5" />
								~{routine.estimatedMinutes}m
							</span>
							<span>{formatRecurrenceLabel(routine)}</span>
							<span>{focus.label}</span>
							{#if routine.activityName}
								<span class="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">
									<Link2 class="size-3.5" />
									{routine.activityName}
								</span>
							{/if}
							{#each routine.tags as tag (tag.id)}
								<span class="inline-flex items-center gap-0.5 text-muted-foreground">
									<Hash class="size-3 opacity-70" />
									{tag.name}
								</span>
							{/each}
						</div>
					</div>
				</div>

				<div class="flex shrink-0 items-center gap-1">
					<Button
						variant={activeTimer ? 'default' : 'outline'}
						size="sm"
						class={activeTimer ? 'bg-emerald-600 text-white tabular-nums hover:bg-emerald-700' : ''}
						onclick={() => onOpenTimer(routine)}
					>
						<Timer class="size-4" />
						{#if activeTimer}
							{formatMinSec(routineTimer.getElapsedSeconds(activeTimer))}
						{:else}
							{m.routines_timer()}
						{/if}
					</Button>

					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100 lg:data-[state=open]:opacity-100"
									aria-label={m.common_actions()}
								>
									<MoreHorizontal class="size-4" />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							{#if routine.isDueOrOverdue}
								<DropdownMenu.Item onclick={() => submitPostpone('')}>
									<CalendarArrowUp class="size-4" />
									{m.routines_postpone_tomorrow()}
									<DropdownMenu.Shortcut>
										<ShortcutHint id="routines.postpone" variant="menu" />
									</DropdownMenu.Shortcut>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									onclick={() => {
										postponeUntilDate = '';
										postponeDialogOpen = true;
									}}
								>
									<CalendarDays class="size-4" />
									{m.todos_postpone_date()}
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => skipForm?.requestSubmit()}>
									<FastForward class="size-4" />
									{m.routines_skip_occurrence()}
								</DropdownMenu.Item>
							{:else if routine.status !== 'COMPLETED_TODAY'}
								<DropdownMenu.Item onclick={() => pullForm?.requestSubmit()}>
									<CalendarPlus class="size-4" />
									{m.routines_pull_today()}
								</DropdownMenu.Item>
							{/if}
							{#if routine.lastCompletedDate}
								<DropdownMenu.Item onclick={handleUndoLast}>
									<Undo2 class="size-4" />
									{m.routines_undo_last()}
								</DropdownMenu.Item>
							{/if}
							<DropdownMenu.Separator />
							<DropdownMenu.Item onclick={() => onEdit(routine)}>
								<Pencil class="size-4" />
								{m.common_edit()}
								<DropdownMenu.Shortcut>
									<ShortcutHint id="workspace.edit" variant="menu" />
								</DropdownMenu.Shortcut>
							</DropdownMenu.Item>
							{#if onDelete}
								<DropdownMenu.Item variant="destructive" onclick={() => onDelete(routine)}>
									<Trash2 class="size-4" />
									{m.common_delete()}
								</DropdownMenu.Item>
							{/if}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</div>
		{/snippet}
	</ContextMenu.Trigger>

	<ContextMenu.Content>
		<ContextMenu.Item onclick={() => completeForm?.requestSubmit()}>
			<Check class="size-4 text-emerald-600" />
			{m.routines_quick_complete()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="routines.complete" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => onOpenTimer(routine)}>
			<Timer class="size-4" />
			{m.routines_timer()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="routines.openTimer" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => void routineTimer.startDirect(routine, 'countdown')}>
			<Clock class="size-4 text-amber-500" />
			{m.timer_start_countdown()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="workspace.countdown" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Item onclick={() => goto(`/routines/${routine.id}`)}>
			<ExternalLink class="size-4" />
			{m.common_open_details()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="list.open" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		<ContextMenu.Separator />
		{#if routine.isDueOrOverdue}
			<ContextMenu.Item onclick={() => submitPostpone('')}>
				<CalendarArrowUp class="size-4" />
				{m.routines_postpone_tomorrow()}
				<ContextMenu.Shortcut>
					<ShortcutHint id="routines.postpone" variant="menu" />
				</ContextMenu.Shortcut>
			</ContextMenu.Item>
			<ContextMenu.Item
				onclick={() => {
					postponeUntilDate = '';
					postponeDialogOpen = true;
				}}
			>
				<CalendarDays class="size-4" />
				{m.todos_postpone_date()}
			</ContextMenu.Item>
			<ContextMenu.Item onclick={() => skipForm?.requestSubmit()}>
				<FastForward class="size-4" />
				{m.routines_skip_occurrence()}
			</ContextMenu.Item>
		{:else if routine.status !== 'COMPLETED_TODAY'}
			<ContextMenu.Item onclick={() => pullForm?.requestSubmit()}>
				<CalendarPlus class="size-4" />
				{m.routines_pull_today()}
			</ContextMenu.Item>
		{/if}
		{#if routine.lastCompletedDate}
			<ContextMenu.Item onclick={handleUndoLast}>
				<Undo2 class="size-4" />
				{m.routines_undo_last()}
			</ContextMenu.Item>
		{/if}
		<ContextMenu.Separator />
		<ContextMenu.Item onclick={() => onEdit(routine)}>
			<Pencil class="size-4" />
			{m.common_edit()}
			<ContextMenu.Shortcut>
				<ShortcutHint id="workspace.edit" variant="menu" />
			</ContextMenu.Shortcut>
		</ContextMenu.Item>
		{#if onDelete}
			<ContextMenu.Item variant="destructive" onclick={() => onDelete(routine)}>
				<Trash2 class="size-4" />
				{m.common_delete()}
			</ContextMenu.Item>
		{/if}
	</ContextMenu.Content>
</ContextMenu.Root>

<DatePromptDialog
	open={postponeDialogOpen}
	title={m.routines_postpone_dialog_title({ name: routine.name })}
	description={m.routines_postpone_dialog_desc()}
	label={m.routines_next_due_date_label()}
	bind:value={postponeUntilDate}
	onSubmit={() => submitPostpone(postponeUntilDate)}
	onClose={() => (postponeDialogOpen = false)}
/>
