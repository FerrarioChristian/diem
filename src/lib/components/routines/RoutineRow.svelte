<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Archive from '@lucide/svelte/icons/archive';
	import Check from '@lucide/svelte/icons/check';
	import Timer from '@lucide/svelte/icons/timer';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Clock from '@lucide/svelte/icons/clock';
	import Link2 from '@lucide/svelte/icons/link-2';
	import ListChecks from '@lucide/svelte/icons/list-checks';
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
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/ui/focus.js';
	import { formatClock } from '#lib/utils/duration.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import { formatRecurrenceLabel } from '#lib/utils/i18n.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import type { RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		routine: RoutineView;
		showCategoryBadge?: boolean;
		selected?: boolean;
		onSelect?: () => void;
		onOpenTimer: (routine: RoutineView) => void;
		onEdit: (routine: RoutineView) => void;
		onDelete?: (routine: RoutineView) => void;
	}

	let {
		routine,
		showCategoryBadge = false,
		selected = false,
		onSelect,
		onOpenTimer,
		onEdit,
		onDelete
	}: Props = $props();

	let focus = $derived(getFocusMeta(routine.focusLevel));
	let slotMeta = $derived(getTimeSlotMeta(routine.timeSlot));
	let activeTimer = $derived(routineTimer.getTimer(routine.id));
	let activeTimerStatus = $derived(activeTimer ? routineTimer.getStatus(activeTimer) : null);

	let completing = $state(false);
	let checklistOpen = $state(false);
	let postponeUntilDate = $state('');
	let postponeDialogOpen = $state(false);

	async function handleComplete() {
		if (completing) return;
		completing = true;
		const routineId = routine.id;
		const routineName = routine.name;
		try {
			const ok = await postJson(`/api/routines/${routineId}/complete`);
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					m.routines_completed_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/undo`),
					{ undoSuccessMessage: m.routines_undid_toast({ name: routineName }) }
				);
			} else {
				toast.error(m.routines_complete_error());
			}
		} finally {
			completing = false;
		}
	}

	async function submitPostpone(untilDate = '') {
		const routineId = routine.id;
		const routineName = routine.name;
		const ok = await postJson(`/api/routines/${routineId}/postpone`, {
			untilDate: untilDate || undefined
		});
		if (ok) {
			postponeDialogOpen = false;
			await invalidateAll();
			toastWithUndo(
				untilDate
					? m.routines_postponed_date_toast({ name: routineName, date: untilDate })
					: m.routines_postponed_tomorrow_toast({ name: routineName }),
				() => postJson(`/api/routines/${routineId}/clear-schedule`),
				{ undoSuccessMessage: m.routines_restored_today_toast({ name: routineName }) }
			);
		}
	}

	async function handleSkip() {
		const routineId = routine.id;
		const routineName = routine.name;
		const ok = await postJson(`/api/routines/${routineId}/skip`);
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.routines_skipped_toast({ name: routineName }),
				() => postJson(`/api/routines/${routineId}/clear-schedule`),
				{ undoSuccessMessage: m.common_restored_toast({ title: routineName }) }
			);
		}
	}

	async function handlePullToToday() {
		const routineId = routine.id;
		const routineName = routine.name;
		const ok = await postJson(`/api/routines/${routineId}/pull`);
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.routines_pulled_today_toast({ name: routineName }),
				() => postJson(`/api/routines/${routineId}/clear-schedule`),
				{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: routineName }) }
			);
		}
	}

	async function handleUndoLast() {
		const ok = await postJson(`/api/routines/${routine.id}/undo`);
		if (ok) {
			toast(m.routines_undid_last_toast({ name: routine.name }));
			await invalidateAll();
		} else {
			toast.error(m.routines_undo_error());
		}
	}

	async function handleArchive() {
		const routineId = routine.id;
		const routineName = routine.name;
		const ok = await postJson(`/api/routines/${routineId}/archive`, { archived: true });
		if (ok) {
			await invalidateAll();
			toastWithUndo(
				m.routines_archived_toast({ name: routineName }),
				() => postJson(`/api/routines/${routineId}/archive`, { archived: false }),
				{ undoSuccessMessage: m.routines_restored_archive_toast({ name: routineName }) }
			);
		} else {
			toast.error(m.common_action_failed());
		}
	}

	function buildMenuEntries(includePrimary: boolean): ActionMenuInput[] {
		return [
			...(includePrimary
				? [
						{
							label: m.routines_quick_complete(),
							icon: Check,
							iconClass: 'text-emerald-600',
							shortcut: 'routines.complete' as const,
							onSelect: () => void handleComplete()
						},
						{
							label: m.routines_timer(),
							icon: Timer,
							shortcut: 'workspace.timer' as const,
							onSelect: () => onOpenTimer(routine)
						},
						{
							label: m.common_open_details(),
							icon: ExternalLink,
							shortcut: 'list.open' as const,
							onSelect: () => void goto(`/routines/${routine.id}`)
						},
						{ type: 'separator' as const }
					]
				: [
						{
							label: m.routines_timer(),
							icon: Timer,
							shortcut: 'workspace.timer' as const,
							onSelect: () => onOpenTimer(routine)
						},
						{
							label: m.common_open_details(),
							icon: ExternalLink,
							shortcut: 'list.open' as const,
							onSelect: () => void goto(`/routines/${routine.id}`)
						},
						{ type: 'separator' as const }
					]),
			routine.isDueOrOverdue && {
				label: m.routines_postpone_tomorrow(),
				icon: CalendarArrowUp,
				shortcut: 'routines.postpone',
				onSelect: () => submitPostpone('')
			},
			routine.isDueOrOverdue && {
				label: m.todos_postpone_date(),
				icon: CalendarDays,
				onSelect: () => {
					postponeUntilDate = '';
					postponeDialogOpen = true;
				}
			},
			routine.isDueOrOverdue && {
				label: m.routines_skip_occurrence(),
				icon: FastForward,
				onSelect: () => void handleSkip()
			},
			!routine.isDueOrOverdue &&
				routine.status !== 'COMPLETED_TODAY' && {
					label: m.routines_pull_today(),
					icon: CalendarPlus,
					onSelect: () => void handlePullToToday()
				},
			routine.lastCompletedDate && {
				label: m.routines_undo_last(),
				icon: Undo2,
				onSelect: handleUndoLast
			},
			{ type: 'separator' },
			{
				label: m.common_edit(),
				icon: Pencil,
				shortcut: 'workspace.edit',
				onSelect: () => onEdit(routine)
			},
			{
				label: m.common_archive(),
				icon: Archive,
				onSelect: () => void handleArchive()
			},
			onDelete && {
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive' as const,
				onSelect: () => onDelete(routine)
			}
		];
	}
</script>

<ContextMenu.Root>
	<ContextMenu.Trigger>
		{#snippet child({ props })}
			<div
				{...props}
				data-shortcut-row={routine.id}
				data-selected={selected ? 'true' : undefined}
				onclick={() => onSelect?.()}
				class="group -mx-2 px-2 py-3 transition-colors hover:bg-muted/20 {SHORTCUT_ROW_CLASS}"
			>
				<div class="flex items-center justify-between gap-3">
					<div class="flex min-w-0 flex-1 items-start gap-2.5">
						<Button
							type="button"
							disabled={completing}
							onclick={() => void handleComplete()}
							variant="outline"
							size="icon-sm"
							class="mt-0.5 shrink-0 rounded-full border-emerald-500/40 text-emerald-600 hover:bg-emerald-500 hover:text-white dark:text-emerald-400"
							title={m.routines_quick_complete()}
							aria-label={m.routines_quick_complete()}
						>
							<Check class="size-3.5" />
						</Button>

						<div class="flex min-w-0 flex-1 flex-col gap-1">
							<div class="flex flex-wrap items-center gap-1.5">
								<span class="size-2 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
								></span>
								<a href="/routines/{routine.id}" class="text-sm font-medium hover:underline">
									{routine.name}
								</a>

								{#if activeTimer}
									<button
										type="button"
										onclick={() => onOpenTimer(routine)}
										class="inline-flex h-5 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 text-xs font-medium text-emerald-700 tabular-nums transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
									>
										{#if activeTimerStatus === 'running'}
											<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
										{/if}
										{formatClock(routineTimer.getElapsedSeconds(activeTimer))}
									</button>
								{/if}

								{#if routine.isPulledEarly}
									<Badge variant="secondary" class="h-5 px-1.5 text-xs">
										{m.routines_pulled_early()}
									</Badge>
								{:else if routine.status === 'OVERDUE'}
									<Badge
										variant="outline"
										class="h-5 border-amber-400/50 bg-amber-500/10 px-1.5 text-xs text-amber-700 dark:text-amber-300"
									>
										{m.routines_status_overdue({ days: String(routine.daysOverdue) })}
									</Badge>
								{/if}
							</div>

							{#if routine.description}
								<p class="line-clamp-1 text-xs text-muted-foreground">{routine.description}</p>
							{/if}

							<div
								class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground"
							>
								{#if showCategoryBadge && routine.categoryName}
									<span class="inline-flex items-center gap-1">
										<CategoryIcon icon={routine.categoryIcon} class="size-3 opacity-75" />
										{routine.categoryName}
									</span>
								{/if}

								<span>{formatRecurrenceLabel(routine)}</span>

								{#if routine.preferredTime}
									<span class="tabular-nums">{routine.preferredTime}</span>
								{:else if routine.timeSlot !== 'FLEXIBLE'}
									<span>{slotMeta.label}</span>
								{/if}

								<span class="inline-flex items-center gap-1 tabular-nums">
									<Clock class="size-3 opacity-75" />
									~{routine.estimatedMinutes}m
								</span>

								{#if routine.activityId && routine.activityName}
									<a
										href="/activities/{routine.activityId}"
										class="inline-flex items-center gap-1 font-medium text-foreground/75 hover:text-foreground hover:underline"
									>
										<Link2 class="size-3 opacity-75" />
										{routine.activityName}
									</a>
								{/if}

								{#if routine.checklistItems.length > 0}
									<button
										type="button"
										onclick={() => (checklistOpen = !checklistOpen)}
										class="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-foreground/80 transition-colors hover:bg-muted"
									>
										<ListChecks class="size-3" />
										{m.routines_steps_count({ count: String(routine.checklistItems.length) })}
									</button>
								{/if}

								{#each routine.tags as tag (tag.id)}
									<span class="inline-flex items-center gap-0.5 opacity-80">
										<Hash class="size-2.5 opacity-70" />{tag.name}
									</span>
								{/each}
							</div>
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						<Button
							variant={activeTimer ? 'default' : 'outline'}
							size="sm"
							class={activeTimer
								? 'bg-emerald-600 text-white tabular-nums hover:bg-emerald-700'
								: ''}
							onclick={() => onOpenTimer(routine)}
						>
							<Timer class="size-4" />
							<span class="hidden sm:inline">
								{activeTimer ? m.timer_pill_active() : m.routines_timer()}
							</span>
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
								<ActionMenuItems variant="dropdown" entries={buildMenuEntries(false)} />
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>
				</div>

				{#if checklistOpen && routine.checklistItems.length > 0}
					<ol class="mt-2.5 ml-10 flex flex-col gap-1 border-l-2 border-muted pl-3 text-xs">
						{#each routine.checklistItems as item, idx (item.id)}
							<li class="flex items-baseline gap-2 text-muted-foreground">
								<span class="tabular-nums opacity-70">{idx + 1}.</span>
								<span class="text-foreground/85">{item.label}</span>
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		{/snippet}
	</ContextMenu.Trigger>

	<ContextMenu.Content>
		<ActionMenuItems variant="context" entries={buildMenuEntries(true)} />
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
