<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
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
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import DurationCalibrationHint from '#lib/components/shared/DurationCalibrationHint.svelte';
	import RoutineFormDialog from '#lib/components/routines/RoutineFormDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { getFocusMeta, getTimeSlotMeta } from '#lib/ui/focus.js';
	import { formatDeltaSeconds, formatDuration } from '#lib/utils/duration.js';
	import { patchJson, postJson, toastWithUndo } from '#lib/client/toast.js';
	import { formatLocalizedDateTime, formatRecurrenceLabel } from '#lib/utils/i18n.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import type {
		RoutineCompletionDetailRow,
		RoutineCompletionsPage
	} from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let editOpen = $state(false);
	let deleteOpen = $state(false);
	let postponeDialogOpen = $state(false);
	let postponeUntilDate = $state('');
	let completing = $state(false);

	let routine = $derived(data.detail.routine);
	let stats = $derived(data.detail.stats);
	let isArchived = $derived(routine.archivedAt !== null);

	let loadingMoreCompletions = $state(false);
	let extraCompletionsState = $state<{
		baseKey: string;
		items: RoutineCompletionDetailRow[];
		totalCount: number;
		hasMore: boolean;
	}>({ baseKey: '', items: [], totalCount: 0, hasMore: false });

	let completionsBaseKey = $derived(
		`${routine.id}:${stats.totalCompletions}:${data.detail.completions.length}:${data.detail.completions[0]?.id ?? ''}`
	);

	let displayedCompletions = $derived.by(() => {
		if (
			extraCompletionsState.baseKey !== completionsBaseKey ||
			extraCompletionsState.items.length === 0
		) {
			return data.detail.completions;
		}
		const seen = new Set(data.detail.completions.map((c) => c.id));
		return [
			...data.detail.completions,
			...extraCompletionsState.items.filter((c) => !seen.has(c.id))
		];
	});

	let totalCompletionCount = $derived(
		extraCompletionsState.baseKey === completionsBaseKey
			? extraCompletionsState.totalCount
			: stats.totalCompletions
	);

	let hasMoreCompletions = $derived(
		extraCompletionsState.baseKey === completionsBaseKey
			? extraCompletionsState.hasMore
			: data.detail.hasMoreCompletions
	);

	let remainingCompletionsCount = $derived(
		Math.max(0, totalCompletionCount - displayedCompletions.length)
	);

	async function loadMoreCompletions() {
		if (loadingMoreCompletions || !hasMoreCompletions) return;
		loadingMoreCompletions = true;
		const keyAtStart = completionsBaseKey;
		const offset = displayedCompletions.length;
		try {
			const res = await fetch(`/api/routines/${routine.id}/completions?limit=30&offset=${offset}`);
			if (!res.ok) {
				toast.error(m.common_action_failed());
				return;
			}
			const page = (await res.json()) as RoutineCompletionsPage;
			if (completionsBaseKey !== keyAtStart) return;
			const prevItems =
				extraCompletionsState.baseKey === keyAtStart ? extraCompletionsState.items : [];
			extraCompletionsState = {
				baseKey: keyAtStart,
				items: [...prevItems, ...page.completions],
				totalCount: page.totalCount,
				hasMore: page.hasMore
			};
		} catch {
			toast.error(m.common_action_failed());
		} finally {
			loadingMoreCompletions = false;
		}
	}

	useShortcuts({
		'workspace.timer': {
			run: () => {
				timerDialog.openForRoutine(routine);
			},
			when: () => !isArchived
		},
		'routines.complete': {
			run: () => {
				void handleComplete();
			},
			when: () => !isArchived
		},
		'workspace.edit': {
			run: () => {
				editOpen = true;
			},
			label: () => m.routines_edit()
		},
		'routines.postpone': {
			run: () => void submitPostpone(''),
			when: () => !isArchived && routine.isDueOrOverdue
		}
	});

	async function handleToggleArchive(archived: boolean) {
		const routineId = routine.id;
		const routineName = routine.name;
		const ok = await postJson(`/api/routines/${routineId}/archive`, { archived });
		if (ok) {
			await invalidateAll();
			if (archived) {
				toastWithUndo(
					m.routines_archived_toast({ name: routineName }),
					() => postJson(`/api/routines/${routineId}/archive`, { archived: false }),
					{ undoSuccessMessage: m.routines_restored_archive_toast({ name: routineName }) }
				);
			} else {
				toast.success(m.routines_restored_archive_toast({ name: routineName }));
			}
		} else {
			toast.error(m.common_action_failed());
		}
	}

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
				{
					undoSuccessMessage: m.routines_restored_original_schedule_toast({
						name: routineName
					})
				}
			);
		}
	}

	async function handleUndoLast(fromTable = false) {
		const ok = await postJson(`/api/routines/${routine.id}/undo`);
		if (ok) {
			await invalidateAll();
			toast(
				fromTable
					? m.routines_removed_latest_toast()
					: m.routines_undid_last_toast({ name: routine.name })
			);
		}
	}

	async function handleCalibrate(minutes: number) {
		const ok = await patchJson(`/api/routines/${routine.id}/estimate`, {
			estimatedMinutes: minutes
		});
		if (ok) {
			await invalidateAll();
			toast(m.routines_calibrated_toast({ minutes: String(minutes) }));
		}
	}

	let color = $derived(getCategoryColor(routine.categoryColor));
	let focus = $derived(getFocusMeta(routine.focusLevel));
	let slotMeta = $derived(getTimeSlotMeta(routine.timeSlot));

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

<div class="space-y-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="space-y-2">
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="text-2xl font-semibold tracking-tight">{routine.name}</h1>
				{#if isArchived}
					<Badge variant="secondary">{m.routines_archived_badge()}</Badge>
				{/if}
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
			{#if isArchived}
				<Button type="button" size="sm" onclick={() => void handleToggleArchive(false)}>
					<ArchiveRestore class="size-4" />
					{m.common_restore()}
				</Button>
			{:else}
				<Button
					type="button"
					size="sm"
					disabled={completing}
					onclick={() => void handleComplete()}
					class="bg-emerald-600 text-white hover:bg-emerald-700"
				>
					<Check class="size-4" />
					{m.routines_quick_complete()}
				</Button>

				<Button
					variant={routineTimer.isActive(routine.id) ? 'default' : 'outline'}
					size="sm"
					class={routineTimer.isActive(routine.id)
						? 'bg-emerald-600 text-white hover:bg-emerald-700'
						: ''}
					onclick={() => timerDialog.openForRoutine(routine)}
				>
					<Timer class="size-4" />
					{routineTimer.isActive(routine.id) ? m.timer_pill_active() : m.routines_timer()}
				</Button>
			{/if}

			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="outline" size="icon-sm" aria-label={m.common_actions()}>
							<MoreHorizontal class="size-4" />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end">
					{#if !isArchived}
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
							<DropdownMenu.Item onclick={() => void handleSkip()}>
								<FastForward class="size-4" />
								{m.routines_skip_occurrence()}
							</DropdownMenu.Item>
						{:else if routine.status !== 'COMPLETED_TODAY'}
							<DropdownMenu.Item onclick={() => void handlePullToToday()}>
								<CalendarPlus class="size-4" />
								{m.routines_pull_today()}
							</DropdownMenu.Item>
						{/if}
						{#if routine.lastCompletedDate}
							<DropdownMenu.Item onclick={() => void handleUndoLast(false)}>
								<Undo2 class="size-4" />
								{m.routines_undo_last()}
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Separator />
					{/if}
					<DropdownMenu.Item onclick={() => (editOpen = true)}>
						<Pencil class="size-4" />
						{m.common_edit()}
						<DropdownMenu.Shortcut>
							<ShortcutHint id="workspace.edit" variant="menu" />
						</DropdownMenu.Shortcut>
					</DropdownMenu.Item>
					{#if isArchived}
						<DropdownMenu.Item onclick={() => void handleToggleArchive(false)}>
							<ArchiveRestore class="size-4" />
							{m.common_restore()}
						</DropdownMenu.Item>
					{:else}
						<DropdownMenu.Item onclick={() => void handleToggleArchive(true)}>
							<Archive class="size-4" />
							{m.common_archive()}
						</DropdownMenu.Item>
					{/if}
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
			{#if stats.calibration?.shouldSuggest}
				<div class="mt-1.5">
					<DurationCalibrationHint
						calibration={stats.calibration}
						variant="button"
						onApply={(mins) => void handleCalibrate(mins)}
					/>
				</div>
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
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => void handleUndoLast(true)}
					>
						<Undo2 class="size-3.5" />
						{m.routines_undo_last()}
					</Button>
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
							{#each displayedCompletions as comp (comp.id)}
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

					{#if hasMoreCompletions}
						<div class="flex justify-center border-t border-border/60 py-3">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={loadingMoreCompletions}
								onclick={() => void loadMoreCompletions()}
							>
								{loadingMoreCompletions
									? m.common_loading()
									: m.activity_details_load_more({ count: String(remainingCompletionsCount) })}
							</Button>
						</div>
					{/if}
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
