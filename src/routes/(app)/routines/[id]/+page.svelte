<script lang="ts">
	import { enhance } from '$app/forms';
	import Check from '@lucide/svelte/icons/check';
	import Timer from '@lucide/svelte/icons/timer';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import Link2 from '@lucide/svelte/icons/link-2';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import RoutineFormDialog from '#lib/components/routines/RoutineFormDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { getCategoryColor } from '#lib/utils/colors.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/utils/focus.js';
	import { formatDeltaSeconds, formatDuration } from '#lib/utils/duration.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import { formatLocalizedDateTime, formatRecurrenceLabel } from '#lib/utils/i18n.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let editOpen = $state(false);
	let deleteOpen = $state(false);
	let postponeDialogOpen = $state(false);
	let postponeUntilDate = $state('');

	let postponeForm: HTMLFormElement | undefined = $state();
	let skipForm: HTMLFormElement | undefined = $state();
	let pullForm: HTMLFormElement | undefined = $state();
	let undoForm: HTMLFormElement | undefined = $state();
	let completeForm: HTMLFormElement | undefined = $state();

	useShortcuts({
		'workspace.timer': () => {
			void routineTimer.startDirect(routine, 'stopwatch');
		},
		'routines.openTimer': () => {
			routineTimer.openForRoutine(routine);
		},
		'workspace.countdown': () => {
			void routineTimer.startDirect(routine, 'countdown');
		},
		'routines.complete': () => {
			completeForm?.requestSubmit();
		},
		'workspace.edit': {
			run: () => {
				editOpen = true;
			},
			label: () => m.routines_edit()
		},
		'routines.postpone': {
			run: () => submitPostpone(''),
			when: () => routine.isDueOrOverdue
		}
	});

	function submitPostpone(untilDate = '') {
		postponeUntilDate = untilDate;
		queueMicrotask(() => postponeForm?.requestSubmit());
	}

	let routine = $derived(data.detail.routine);
	let stats = $derived(data.detail.stats);
	let color = $derived(getCategoryColor(routine.categoryColor));
	let focus = $derived(getFocusMeta(routine.focusLevel));
	let slotMeta = $derived(getTimeSlotMeta(routine.timeSlot));

	let suggestedCalibrationMin = $derived(
		stats.averageDurationMinutes !== null
			? Math.max(1, Math.round(stats.averageDurationMinutes))
			: null
	);

	function formatDateTime(iso: string): string {
		return formatLocalizedDateTime(iso, true);
	}

	let lastDoneLabel = $derived.by(() => {
		if (stats.lastCompletedDaysAgo === null) return m.routines_last_never();
		if (stats.lastCompletedDaysAgo === 0) return m.common_today();
		if (stats.lastCompletedDaysAgo === 1) return m.routines_last_yesterday();
		return m.routines_last_days_ago({ days: String(stats.lastCompletedDaysAgo) });
	});
</script>

<svelte:head>
	<title>{routine.name} · {m.routines_title()} · {m.app_name()}</title>
</svelte:head>

<form
	bind:this={postponeForm}
	method="POST"
	action="?/postpone"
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
	{#if postponeUntilDate}
		<input type="hidden" name="untilDate" value={postponeUntilDate} />
	{/if}
</form>

<form
	bind:this={skipForm}
	method="POST"
	action="?/skip"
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
></form>

<form
	bind:this={pullForm}
	method="POST"
	action="?/pullToToday"
	class="hidden"
	use:enhance={() => {
		const routineId = routine.id;
		const routineName = routine.name;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toastWithUndo(
					m.routines_pulled_today_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/clear-schedule`),
					{
						undoSuccessMessage: m.routines_restored_original_schedule_toast({
							name: routineName
						})
					}
				);
			}
			await update();
		};
	}}
></form>

<form
	bind:this={undoForm}
	method="POST"
	action="?/undo"
	class="hidden"
	use:enhance={() => {
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toast(m.routines_undid_last_toast({ name: routine.name }));
			}
			await update();
		};
	}}
></form>

<div class="space-y-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="space-y-2">
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="text-2xl font-semibold tracking-tight">{routine.name}</h1>
				{#if routine.groups.length > 0}
					{#each routine.groups as grp (grp.id)}
						<Badge variant="secondary">{grp.name}</Badge>
					{/each}
				{:else}
					<Badge variant="outline" class="font-normal text-muted-foreground">
						{m.routines_standalone_badge()}
					</Badge>
				{/if}
				{#if routine.categoryName}
					<Badge variant="outline" class="gap-1.5 font-normal {color.badgeClass}">
						<span class="size-1.5 rounded-full {color.dotClass}"></span>
						{routine.categoryName}
					</Badge>
				{/if}
				<Badge variant="outline" class="gap-1.5 font-normal {focus.badgeClass}">
					<span class="size-1.5 rounded-full {focus.dotClass}"></span>
					{focus.label}
				</Badge>
				{#each routine.tags as tag (tag.id)}
					<Badge
						variant="outline"
						class="gap-1 font-normal {getCategoryColor(tag.color).badgeClass}"
					>
						<Hash class="size-3 opacity-70" />
						{tag.name}
					</Badge>
				{/each}
			</div>

			{#if routine.description}
				<p class="max-w-2xl text-sm text-muted-foreground">{routine.description}</p>
			{/if}

			<div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
				<span>{formatRecurrenceLabel(routine)}</span>
				<span>·</span>
				<span class="font-mono tabular-nums">
					{m.routines_est_short({ minutes: String(routine.estimatedMinutes) })}
				</span>
				{#if routine.preferredTime}
					<span>·</span>
					<span class="font-mono tabular-nums">{routine.preferredTime}</span>
				{:else if routine.timeSlot !== 'FLEXIBLE'}
					<span>·</span>
					<span>{slotMeta.label}</span>
				{/if}
				{#if routine.activityId && routine.activityName}
					<span>·</span>
					<a
						href="/activities/{routine.activityId}"
						class="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
					>
						<Link2 class="size-3.5" />
						{routine.activityName}
					</a>
				{/if}
			</div>
		</div>

		<div class="flex shrink-0 items-center gap-2">
			<form
				bind:this={completeForm}
				method="POST"
				action="?/complete"
				use:enhance={() => {
					const routineId = routine.id;
					const routineName = routine.name;
					return async ({ result, update }) => {
						if (result.type === 'success') {
							toastWithUndo(
								m.routines_completed_toast({ name: routineName }),
								() => postJson(`/api/routines/${routineId}/undo`),
								{ undoSuccessMessage: m.routines_undid_toast({ name: routineName }) }
							);
						}
						await update();
					};
				}}
			>
				<Button type="submit" size="sm" class="bg-emerald-600 text-white hover:bg-emerald-700">
					<Check class="size-4" />
					{m.routines_quick_complete()}
				</Button>
			</form>

			<Button
				variant={routineTimer.isTracking(routine.id) ? 'default' : 'outline'}
				size="sm"
				class={routineTimer.isTracking(routine.id)
					? 'bg-emerald-600 text-white hover:bg-emerald-700'
					: ''}
				onclick={() => routineTimer.openForRoutine(routine)}
			>
				<Timer class="size-4" />
				{routineTimer.isTracking(routine.id) ? m.timer_pill_active() : m.routines_timer()}
			</Button>

			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="outline" size="icon-sm" aria-label={m.common_actions()}>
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
						<DropdownMenu.Item onclick={() => undoForm?.requestSubmit()}>
							<Undo2 class="size-4" />
							{m.routines_undo_last()}
						</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Separator />
					<DropdownMenu.Item onclick={() => (editOpen = true)}>
						<Pencil class="size-4" />
						{m.common_edit()}
						<DropdownMenu.Shortcut>
							<ShortcutHint id="workspace.edit" variant="menu" />
						</DropdownMenu.Shortcut>
					</DropdownMenu.Item>
					<DropdownMenu.Item variant="destructive" onclick={() => (deleteOpen = true)}>
						<Trash2 class="size-4" />
						{m.common_delete()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	</div>

	<DatePromptDialog
		open={postponeDialogOpen}
		title={m.routines_postpone_dialog_title({ name: routine.name })}
		description={m.routines_postpone_dialog_desc()}
		label={m.routines_next_due_date_label()}
		bind:value={postponeUntilDate}
		onSubmit={() => submitPostpone(postponeUntilDate)}
		onClose={() => (postponeDialogOpen = false)}
	/>

	<!-- Unified KPI Strip -->
	<div
		class="grid grid-cols-2 divide-y divide-border/60 rounded-2xl border bg-card/40 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0"
	>
		<div class="p-4 sm:p-5">
			<p class="text-xs font-medium text-muted-foreground">{m.routines_detail_last_completed()}</p>
			<p class="mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums">
				{lastDoneLabel}
			</p>
			<p class="mt-0.5 text-xs text-muted-foreground">{routine.lastCompletedDate ?? '—'}</p>
		</div>

		<div class="p-4 sm:p-5">
			<p class="text-xs font-medium text-muted-foreground">{m.routines_detail_next_due()}</p>
			<p class="mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums">
				{routine.nextDueDate}
			</p>
			<p class="mt-0.5 text-xs text-muted-foreground">
				{#if routine.status === 'OVERDUE'}
					{m.routines_status_overdue({ days: String(routine.daysOverdue) })}
				{:else if routine.status === 'DUE_TODAY'}
					{m.routines_status_due_today()}
				{:else if routine.status === 'COMPLETED_TODAY'}
					{m.routines_status_completed_today()}
				{:else if routine.status === 'POSTPONED'}
					{m.routines_postponed()}
				{:else}
					{m.routines_status_upcoming({ days: String(routine.daysUntilDue) })}
				{/if}
			</p>
		</div>

		<div class="p-4 sm:p-5">
			<p class="text-xs font-medium text-muted-foreground">{m.routines_detail_avg_actual()}</p>
			<p class="mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums">
				{stats.averageDurationMinutes !== null ? `${stats.averageDurationMinutes}m` : '—'}
			</p>
			{#if suggestedCalibrationMin !== null && suggestedCalibrationMin !== routine.estimatedMinutes}
				<form
					method="POST"
					action="?/calibrate"
					class="mt-1.5"
					use:enhance={() => {
						return async ({ result, update }) => {
							if (result.type === 'success') {
								toast(m.routines_calibrated_toast({ minutes: String(suggestedCalibrationMin) }));
							}
							await update();
						};
					}}
				>
					<input type="hidden" name="estimatedMinutes" value={suggestedCalibrationMin} />
					<Button type="submit" variant="outline" size="xs">
						<SlidersHorizontal class="size-3" />
						{m.routines_detail_set_minutes({ minutes: String(suggestedCalibrationMin) })}
					</Button>
				</form>
			{:else}
				<p class="mt-0.5 text-xs text-muted-foreground">
					{m.routines_detail_vs_est({ minutes: String(routine.estimatedMinutes) })}
				</p>
			{/if}
		</div>

		<div class="p-4 sm:p-5">
			<p class="text-xs font-medium text-muted-foreground">{m.routines_detail_on_time_rate()}</p>
			<p
				class="mt-1.5 font-mono text-xl font-semibold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400"
			>
				{stats.onTimeRatePercent}%
			</p>
			<p class="mt-0.5 text-xs text-muted-foreground">
				{m.routines_detail_logged_count({ count: String(stats.totalCompletions) })}
			</p>
		</div>

		<div class="col-span-2 p-4 sm:col-span-1 sm:p-5">
			<p class="text-xs font-medium text-muted-foreground">{m.routines_detail_streak()}</p>
			<p class="mt-1.5 font-mono text-xl font-semibold tracking-tight tabular-nums">
				{stats.currentStreak}d
			</p>
			<p class="mt-0.5 text-xs text-muted-foreground">
				{m.routines_detail_best_streak({ days: String(stats.longestStreak) })}
			</p>
		</div>
	</div>

	<div class="grid items-start gap-8 {routine.checklistItems.length > 0 ? 'lg:grid-cols-12' : ''}">
		{#if routine.checklistItems.length > 0}
			<section class="space-y-3 rounded-2xl border bg-card/30 p-5 lg:col-span-4">
				<h2 class="text-sm font-semibold tracking-tight">{m.routines_checklist()}</h2>
				<ol class="divide-y divide-border/50 text-sm">
					{#each routine.checklistItems as item, idx (item.id)}
						<li class="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
							<span
								class="mt-0.5 w-5 shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
							>
								{idx + 1}.
							</span>
							<span class="min-w-0 flex-1">{item.label}</span>
						</li>
					{/each}
				</ol>
			</section>
		{/if}

		<section class="min-w-0 space-y-3 {routine.checklistItems.length > 0 ? 'lg:col-span-8' : ''}">
			<div class="flex items-center justify-between gap-2">
				<div>
					<h2 class="text-base font-semibold tracking-tight">{m.routines_detail_recent_title()}</h2>
					<p class="text-sm text-muted-foreground">
						{m.routines_detail_recent_desc()}
					</p>
				</div>

				{#if data.detail.completions.length > 0}
					<form
						method="POST"
						action="?/undo"
						use:enhance={() => {
							return async ({ result, update }) => {
								if (result.type === 'success') toast(m.routines_removed_latest_toast());
								await update();
							};
						}}
					>
						<Button type="submit" variant="outline" size="sm">
							<Undo2 class="size-3.5" />
							{m.routines_undo_last()}
						</Button>
					</form>
				{/if}
			</div>

			{#if data.detail.completions.length === 0}
				<div
					class="rounded-2xl border border-dashed py-10 text-center text-sm text-muted-foreground"
				>
					{m.routines_detail_no_completions()}
				</div>
			{:else}
				<div>
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>{m.routines_detail_col_completed_at()}</Table.Head>
								<Table.Head>{m.activity_details_duration()}</Table.Head>
								<Table.Head>{m.routines_detail_col_delta()}</Table.Head>
								<Table.Head>{m.common_status()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.common_notes()}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.detail.completions as comp (comp.id)}
								{@const delta =
									comp.actualDurationSeconds !== null
										? comp.actualDurationSeconds - routine.estimatedMinutes * 60
										: null}
								<Table.Row>
									<Table.Cell class="font-mono tabular-nums">
										{formatDateTime(comp.completedAt)}
									</Table.Cell>
									<Table.Cell class="font-mono tabular-nums">
										{comp.actualDurationSeconds !== null
											? formatDuration(comp.actualDurationSeconds, { showSeconds: true })
											: `~${routine.estimatedMinutes}m`}
									</Table.Cell>
									<Table.Cell class="font-mono tabular-nums">
										{#if delta !== null}
											<span
												class={delta <= 0
													? 'text-emerald-600 dark:text-emerald-400'
													: 'text-amber-600 dark:text-amber-400'}
											>
												{formatDeltaSeconds(delta)}
											</span>
										{:else}
											<span class="text-muted-foreground">—</span>
										{/if}
									</Table.Cell>
									<Table.Cell>
										{#if comp.onTime}
											<Badge variant="secondary" class="text-emerald-600 dark:text-emerald-400">
												{m.routines_detail_status_on_time()}
											</Badge>
										{:else}
											<Badge
												variant="outline"
												class="border-amber-400/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
											>
												{m.routines_detail_status_late()}
											</Badge>
										{/if}
									</Table.Cell>
									<Table.Cell class="hidden max-w-72 truncate text-muted-foreground md:table-cell">
										{comp.notes ?? '—'}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			{/if}
		</section>
	</div>
</div>

<RoutineFormDialog
	bind:open={editOpen}
	groups={data.groups}
	categories={data.categories}
	activities={data.activities}
	tags={data.tags}
	editing={routine}
	onClose={() => (editOpen = false)}
/>

<AlertDialog.Root bind:open={deleteOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.routines_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.routines_delete_confirm_desc()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form method="POST" action="?/delete">
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
