<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Check from '@lucide/svelte/icons/check';
	import Clock from '@lucide/svelte/icons/clock';
	import Layers from '@lucide/svelte/icons/layers';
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
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import DurationCalibrationHint from '#lib/components/shared/DurationCalibrationHint.svelte';
	import ConsistencyHeatmap from '#lib/components/routines/ConsistencyHeatmap.svelte';
	import RoutineFormDialog from '#lib/components/routines/RoutineFormDialog.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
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

	let nextDueStatusLabel = $derived.by(() => {
		if (routine.status === 'OVERDUE') {
			return m.routines_status_overdue({ days: String(routine.daysOverdue) });
		}
		if (routine.status === 'DUE_TODAY') return m.routines_status_due_today();
		if (routine.status === 'COMPLETED_TODAY') return m.routines_status_completed_today();
		if (routine.status === 'POSTPONED') return m.routines_postponed();
		return m.routines_status_upcoming({ days: String(routine.daysUntilDue) });
	});

	const headerMenuEntries = $derived.by<ActionMenuInput[]>(() => [
		...(!isArchived
			? [
					routine.isDueOrOverdue && {
						label: m.routines_postpone_tomorrow(),
						icon: CalendarArrowUp,
						shortcut: 'routines.postpone' as const,
						onSelect: () => void submitPostpone('')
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
						onSelect: () => void handleUndoLast(false)
					},
					{ type: 'separator' as const }
				]
			: []),
		{
			label: m.common_edit(),
			icon: Pencil,
			shortcut: 'workspace.edit',
			onSelect: () => (editOpen = true)
		},
		isArchived
			? {
					label: m.common_restore(),
					icon: ArchiveRestore,
					onSelect: () => void handleToggleArchive(false)
				}
			: {
					label: m.common_archive(),
					icon: Archive,
					onSelect: () => void handleToggleArchive(true)
				},
		{ type: 'separator' },
		{
			label: m.common_delete(),
			icon: Trash2,
			variant: 'destructive',
			onSelect: () => (deleteOpen = true)
		}
	]);
</script>

<svelte:head>
	<title>{routine.name} · {m.routines_title()} · {m.app_name()}</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<header class="flex flex-col gap-3">
		<a
			href="/routines"
			class="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
		>
			<ArrowLeft class="size-3.5" />
			{m.nav_routines()}
		</a>

		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="flex min-w-0 flex-1 flex-col gap-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<span class="size-2.5 shrink-0 rounded-full {focus.dotClass}" title={focus.label}></span>
					<h1 class="text-2xl font-semibold tracking-tight">{routine.name}</h1>

					{#if isArchived}
						<Badge variant="secondary" class="h-5 px-1.5 text-xs font-normal">
							{m.routines_archived_badge()}
						</Badge>
					{:else if routine.status === 'OVERDUE'}
						<Badge
							variant="outline"
							class="h-5 border-amber-400/50 bg-amber-500/10 px-1.5 text-xs text-amber-700 dark:text-amber-300"
						>
							{m.routines_status_overdue({ days: String(routine.daysOverdue) })}
						</Badge>
					{:else if routine.status === 'DUE_TODAY'}
						<Badge
							variant="outline"
							class="h-5 border-emerald-500/40 bg-emerald-500/10 px-1.5 text-xs text-emerald-700 dark:text-emerald-300"
						>
							{routine.isPulledEarly ? m.routines_pulled_early() : m.routines_status_due_today()}
						</Badge>
					{:else if routine.status === 'COMPLETED_TODAY'}
						<Badge
							variant="secondary"
							class="h-5 px-1.5 text-xs text-emerald-600 dark:text-emerald-400"
						>
							{m.routines_status_completed_today()}
						</Badge>
					{/if}
				</div>

				{#if routine.description}
					<p class="max-w-2xl text-sm text-muted-foreground">{routine.description}</p>
				{/if}

				<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					{#each routine.groups as grp (grp.id)}
						<span class="inline-flex items-center gap-1 font-medium text-foreground/80">
							<Layers class="size-3 opacity-75" />
							{grp.name}
						</span>
					{/each}

					{#if routine.categoryName}
						<span class="inline-flex items-center gap-1">
							<CategoryIcon icon={routine.categoryIcon} class="size-3 opacity-75" />
							{routine.categoryName}
						</span>
					{/if}

					<span>{focus.label}</span>
					<span>{formatRecurrenceLabel(routine)}</span>

					<span class="inline-flex items-center gap-1 tabular-nums">
						<Clock class="size-3 opacity-75" />
						{m.routines_est_short({ minutes: String(routine.estimatedMinutes) })}
					</span>

					{#if routine.preferredTime}
						<span class="tabular-nums">{routine.preferredTime}</span>
					{:else if routine.timeSlot !== 'FLEXIBLE'}
						<span>{slotMeta.label}</span>
					{/if}

					{#if routine.activityId && routine.activityName}
						<a
							href="/activities/{routine.activityId}"
							class="inline-flex items-center gap-1 font-medium text-foreground/80 hover:text-foreground hover:underline"
						>
							<Link2 class="size-3 opacity-75" />
							{routine.activityName}
						</a>
					{/if}

					{#each routine.tags as tag (tag.id)}
						<span class="inline-flex items-center gap-0.5 opacity-85">
							<Hash class="size-2.5 opacity-70" />{tag.name}
						</span>
					{/each}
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
						<ActionMenuItems variant="dropdown" entries={headerMenuEntries} />
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-x-6 gap-y-3 py-1 sm:grid-cols-4">
		<div>
			<p class="text-xs text-muted-foreground">{m.routines_detail_next_due()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{routine.nextDueDate}
			</p>
			<p class="text-xs text-muted-foreground">
				{nextDueStatusLabel} · {lastDoneLabel}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.routines_detail_avg_actual()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{stats.averageDurationMinutes !== null ? `${stats.averageDurationMinutes}m` : '—'}
			</p>
			{#if stats.calibration?.shouldSuggest}
				<div class="mt-1">
					<DurationCalibrationHint
						calibration={stats.calibration}
						variant="button"
						onApply={(mins) => void handleCalibrate(mins)}
					/>
				</div>
			{:else}
				<p class="text-xs text-muted-foreground tabular-nums">
					{m.routines_detail_vs_est({ minutes: String(routine.estimatedMinutes) })}
				</p>
			{/if}
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.routines_detail_on_time_rate()}</p>
			<p
				class="mt-1 text-xl font-semibold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400"
			>
				{stats.onTimeRatePercent}%
			</p>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.routines_detail_logged_count({ count: String(stats.totalCompletions) })}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.routines_detail_streak()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{stats.currentStreak}d
			</p>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.routines_detail_best_streak({ days: String(stats.longestStreak) })}
			</p>
		</div>
	</section>

	<div class="grid items-start gap-6 {routine.checklistItems.length > 0 ? 'lg:grid-cols-12' : ''}">
		{#if routine.checklistItems.length > 0}
			<Card.Root class="lg:col-span-4">
				<Card.Header class="flex flex-row items-center justify-between pb-3">
					<Card.Title class="text-sm font-semibold">{m.routines_checklist()}</Card.Title>
					<span class="text-xs text-muted-foreground tabular-nums">
						{routine.checklistItems.length}
					</span>
				</Card.Header>
				<Card.Content>
					<ol class="divide-y divide-border/50 text-sm">
						{#each routine.checklistItems as item, idx (item.id)}
							<li class="flex items-baseline gap-2.5 py-2 first:pt-0 last:pb-0">
								<span class="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
									{idx + 1}.
								</span>
								<span class="min-w-0 flex-1">{item.label}</span>
							</li>
						{/each}
					</ol>
				</Card.Content>
			</Card.Root>
		{/if}

		<div class="min-w-0 {routine.checklistItems.length > 0 ? 'lg:col-span-8' : ''}">
			<ConsistencyHeatmap
				rawCompletions={data.detail.heatmapCompletions}
				todayStr={data.detail.todayStr}
				routineId={routine.id}
				showRoutineFilter={false}
				showStats={false}
			/>
		</div>
	</div>

	<section class="flex flex-col gap-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-col gap-0.5">
				<div class="flex items-center gap-2">
					<h2 class="text-base font-semibold tracking-tight">
						{m.routines_detail_recent_title()}
					</h2>
					{#if totalCompletionCount > 0}
						<span class="text-xs text-muted-foreground tabular-nums">
							{totalCompletionCount}
						</span>
					{/if}
				</div>
				<p class="text-xs text-muted-foreground">
					{m.routines_detail_recent_desc()}
				</p>
			</div>

			{#if data.detail.completions.length > 0}
				<Button type="button" variant="outline" size="xs" onclick={() => void handleUndoLast(true)}>
					<Undo2 class="size-3.5" />
					{m.routines_undo_last()}
				</Button>
			{/if}
		</div>

		{#if data.detail.completions.length === 0}
			<div class="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
				{m.routines_detail_no_completions()}
			</div>
		{:else}
			<div>
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>{m.routines_detail_col_completed_at()}</Table.Head>
							<Table.Head>{m.activity_details_duration()}</Table.Head>
							<Table.Head class="text-right">{m.common_status()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each displayedCompletions as comp (comp.id)}
							{@const delta =
								comp.actualDurationSeconds !== null
									? comp.actualDurationSeconds - routine.estimatedMinutes * 60
									: null}
							<Table.Row>
								<Table.Cell class="py-3">
									<div class="flex flex-col gap-0.5">
										<span class="text-sm tabular-nums">
											{formatDateTime(comp.completedAt)}
										</span>
										{#if comp.notes}
											<span class="line-clamp-1 max-w-md text-xs text-muted-foreground">
												{comp.notes}
											</span>
										{/if}
									</div>
								</Table.Cell>
								<Table.Cell class="py-3 tabular-nums">
									<div class="flex flex-wrap items-baseline gap-1.5">
										<span class="text-sm font-medium">
											{comp.actualDurationSeconds !== null
												? formatDuration(comp.actualDurationSeconds, { showSeconds: true })
												: `~${routine.estimatedMinutes}m`}
										</span>
										{#if delta !== null}
											<span
												class="text-xs {delta <= 0
													? 'text-emerald-600 dark:text-emerald-400'
													: 'text-amber-600 dark:text-amber-400'}"
											>
												{formatDeltaSeconds(delta)}
											</span>
										{/if}
									</div>
								</Table.Cell>
								<Table.Cell class="py-3 text-right">
									{#if comp.onTime}
										<span class="text-xs text-muted-foreground">
											{m.routines_detail_status_on_time()}
										</span>
									{:else}
										<Badge
											variant="outline"
											class="h-5 border-amber-400/50 bg-amber-500/10 px-1.5 text-xs text-amber-700 dark:text-amber-300"
										>
											{m.routines_detail_status_late()}
										</Badge>
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>

				{#if hasMoreCompletions}
					<div class="flex justify-center py-3">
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

<DatePromptDialog
	open={postponeDialogOpen}
	title={m.routines_postpone_dialog_title({ name: routine.name })}
	description={m.routines_postpone_dialog_desc()}
	label={m.routines_next_due_date_label()}
	bind:value={postponeUntilDate}
	onSubmit={() => submitPostpone(postponeUntilDate)}
	onClose={() => (postponeDialogOpen = false)}
/>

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
