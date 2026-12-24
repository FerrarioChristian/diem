<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import Plus from '@lucide/svelte/icons/plus';
	import Layers from '@lucide/svelte/icons/layers';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import { toast } from 'svelte-sonner';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import RoutineSessionGroup from '#lib/components/routines/RoutineSessionGroup.svelte';
	import RoutineRow from '#lib/components/routines/RoutineRow.svelte';
	import RoutineTable from '#lib/components/routines/RoutineTable.svelte';
	import RoutineFormDialog from '#lib/components/routines/RoutineFormDialog.svelte';
	import RoutineGroupDialog from '#lib/components/routines/RoutineGroupDialog.svelte';
	import RoutineGroupsManagerDialog from '#lib/components/routines/RoutineGroupsManagerDialog.svelte';
	import SessionRunnerDialog from '#lib/components/routines/SessionRunnerDialog.svelte';
	import ConsistencyHeatmap from '#lib/components/routines/ConsistencyHeatmap.svelte';
	import RoutineSessionChart from '#lib/components/routines/RoutineSessionChart.svelte';
	import FilterBar from '#lib/components/shared/FilterBar.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation } from '#lib/stores/list-navigation.svelte.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { FOCUS_LEVEL_META, type FocusLevel } from '#lib/utils/focus.js';
	import { postFormAction, postJson, toastWithUndo } from '#lib/client/toast.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import type { RoutineGroupView } from '#lib/server/services/routine-group.service.js';
	import type { RoutineSessionSummary, RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let activeTab = $derived(data.initialTab);
	let searchQuery = $state('');
	let selectedGroupId = $state<string>('all');
	let selectedFocusLevels = $state<FocusLevel[]>([]);
	let selectedTagId = $state<string>('all');
	let formOpen = $state(false);
	let editingRoutine = $state<RoutineView | null>(null);
	let deletingRoutine = $state<RoutineView | null>(null);
	let groupsManagerOpen = $state(false);
	let groupDialogOpen = $state(false);
	let editingGroup = $state<RoutineGroupView | null>(null);
	let runnerSession = $state<RoutineSessionSummary | null>(null);
	let runnerOpen = $state(false);

	let hasActiveFilters = $derived(
		searchQuery.trim() !== '' ||
			selectedGroupId !== 'all' ||
			selectedFocusLevels.length > 0 ||
			selectedTagId !== 'all'
	);

	function clearFilters() {
		searchQuery = '';
		selectedGroupId = 'all';
		selectedFocusLevels = [];
		selectedTagId = 'all';
	}

	function handleTabChange(val: string) {
		activeTab = val;
		try {
			const url = new URL(window.location.href);
			url.searchParams.set('tab', val);
			replaceState(url, {});
		} catch {
			// Ignore during SSR
		}
	}

	function openEditGroupById(groupId: string) {
		const found = data.groups.find((g) => g.id === groupId) ?? null;
		if (!found) return;
		editingGroup = found;
		groupDialogOpen = true;
	}

	let dueSessionGroups = $derived.by(() => {
		if (selectedGroupId === '__standalone__') return [];
		const q = searchQuery.trim().toLowerCase();
		const matches = (r: RoutineView) => {
			if (pendingRoutineIds.has(r.id)) return false;
			if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(r.focusLevel)) {
				return false;
			}
			if (selectedTagId !== 'all' && !r.tags.some((t) => t.id === selectedTagId)) return false;
			if (q) {
				const hay =
					`${r.name} ${r.sessionGroup} ${r.tags.map((t) => t.name).join(' ')}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		};
		return data.sessionSummaries
			.filter((s) => selectedGroupId === 'all' || s.groupId === selectedGroupId)
			.map((s) => {
				if (
					pendingRoutineIds.size === 0 &&
					selectedFocusLevels.length === 0 &&
					selectedTagId === 'all' &&
					!q
				) {
					return s;
				}
				const filteredDue = s.dueRoutines.filter(matches);
				const filteredUpcoming = s.upcomingSoonRoutines.filter(matches);
				return {
					...s,
					dueTasks: filteredDue.length,
					totalEstimatedMinutesDue: filteredDue.reduce((acc, r) => acc + r.estimatedMinutes, 0),
					dueRoutines: filteredDue,
					upcomingSoonRoutines: filteredUpcoming
				};
			})
			.filter((s) => s.dueTasks > 0);
	});

	let filteredStandaloneDue = $derived.by(() => {
		if (selectedGroupId !== 'all' && selectedGroupId !== '__standalone__') return [];
		const q = searchQuery.trim().toLowerCase();
		return data.standaloneDueRoutines.filter((r) => {
			if (pendingRoutineIds.has(r.id)) return false;
			if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(r.focusLevel)) {
				return false;
			}
			if (selectedTagId !== 'all' && !r.tags.some((t) => t.id === selectedTagId)) return false;
			if (q) {
				const hay = `${r.name} ${r.tags.map((t) => t.name).join(' ')}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let filteredStandaloneUpcoming = $derived.by(() => {
		if (selectedGroupId !== 'all' && selectedGroupId !== '__standalone__') return [];
		const q = searchQuery.trim().toLowerCase();
		return data.standaloneUpcomingSoonRoutines.filter((r) => {
			if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(r.focusLevel)) {
				return false;
			}
			if (selectedTagId !== 'all' && !r.tags.some((t) => t.id === selectedTagId)) return false;
			if (q) {
				const hay = `${r.name} ${r.tags.map((t) => t.name).join(' ')}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	});

	let selectableDueRoutines = $derived.by(() => {
		const seen: Record<string, true> = {};
		const list: RoutineView[] = [];
		for (const group of dueSessionGroups) {
			for (const r of group.dueRoutines) {
				if (!seen[r.id]) {
					seen[r.id] = true;
					list.push(r);
				}
			}
		}
		for (const r of filteredStandaloneDue) {
			if (!seen[r.id]) {
				seen[r.id] = true;
				list.push(r);
			}
		}
		return list;
	});

	const pendingRoutineIds = new SvelteSet<string>();

	async function triggerSelectedRoutineAction(type: 'complete' | 'postpone', routine: RoutineView) {
		if (pendingRoutineIds.has(routine.id)) return;
		pendingRoutineIds.add(routine.id);
		try {
			const ok =
				type === 'complete'
					? await postJson(`/api/routines/${routine.id}/complete`)
					: await postFormAction('?/postpone', { id: routine.id });
			if (ok) {
				await invalidateAll();
				if (type === 'complete') {
					toastWithUndo(
						m.routines_completed_toast({ name: routine.name }),
						() => postJson(`/api/routines/${routine.id}/undo`),
						{ undoSuccessMessage: m.routines_undid_toast({ name: routine.name }) }
					);
				} else {
					toastWithUndo(
						m.routines_postponed_tomorrow_toast({ name: routine.name }),
						() => postJson(`/api/routines/${routine.id}/clear-schedule`),
						{ undoSuccessMessage: m.routines_restored_today_toast({ name: routine.name }) }
					);
				}
			} else {
				toast.error(
					type === 'complete' ? m.routines_complete_error() : m.routines_postpone_error()
				);
			}
		} catch {
			toast.error(type === 'complete' ? m.routines_complete_error() : m.routines_postpone_error());
		} finally {
			pendingRoutineIds.delete(routine.id);
		}
	}

	const dueNav = createListNavigation({
		getItems: () => selectableDueRoutines,
		getId: (r) => r.id,
		onOpen: (r) => {
			void goto(`/routines/${r.id}`);
		},
		when: () => activeTab === 'today'
	});

	useShortcuts({
		'page.create': {
			run: () => {
				editingRoutine = null;
				formOpen = true;
			},
			label: () => m.routines_new()
		}
	});

	useShortcuts(
		{
			'workspace.timer': () => {
				if (dueNav.selectedItem) void routineTimer.startDirect(dueNav.selectedItem, 'stopwatch');
			},
			'routines.openTimer': () => {
				if (dueNav.selectedItem) routineTimer.openForRoutine(dueNav.selectedItem);
			},
			'workspace.countdown': () => {
				if (dueNav.selectedItem) void routineTimer.startDirect(dueNav.selectedItem, 'countdown');
			},
			'routines.complete': () => {
				if (dueNav.selectedItem) void triggerSelectedRoutineAction('complete', dueNav.selectedItem);
			},
			'workspace.edit': () => {
				if (dueNav.selectedItem) {
					editingRoutine = dueNav.selectedItem;
					formOpen = true;
				}
			},
			'routines.postpone': {
				run: () => {
					if (dueNav.selectedItem) {
						void triggerSelectedRoutineAction('postpone', dueNav.selectedItem);
					}
				},
				when: () => Boolean(dueNav.selectedItem?.isDueOrOverdue)
			}
		},
		{ when: () => activeTab === 'today' && dueNav.selectedItem !== null }
	);
</script>

<svelte:head>
	<title>{m.routines_title()} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">{m.routines_title()}</h1>
			<p class="text-sm text-muted-foreground">{m.routines_subtitle()}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="outline" onclick={() => (groupsManagerOpen = true)}>
				<Layers class="size-4" />
				{m.routines_manage_groups()}
			</Button>
			<Button
				onclick={() => {
					editingRoutine = null;
					formOpen = true;
				}}
			>
				<Plus class="size-4" />
				{m.routines_new()}
				<ShortcutHint
					id="page.create"
					variant="kbd"
					class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
				/>
			</Button>
		</div>
	</div>

	<Tabs.Root value={activeTab} onValueChange={handleTabChange}>
		<Tabs.List>
			<Tabs.Trigger value="today">{m.routines_tab_today()}</Tabs.Trigger>
			<Tabs.Trigger value="all">
				{m.routines_tab_all()} ({data.routines.length})
			</Tabs.Trigger>
			<Tabs.Trigger value="stats">{m.routines_tab_stats()}</Tabs.Trigger>
		</Tabs.List>

		<Tabs.Content value="today" class="mt-5 space-y-6">
			<div class="grid grid-cols-2 gap-6 lg:grid-cols-4">
				<div>
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_due()}</p>
					<p class="mt-1 font-mono text-2xl font-semibold tabular-nums">
						{data.stats.dueTodayCount}
					</p>
					{#if data.stats.overdueCount > 0}
						<p class="mt-0.5 text-xs text-amber-600 dark:text-amber-400">
							{m.dashboard_kpi_routines_overdue({ count: String(data.stats.overdueCount) })}
						</p>
					{/if}
				</div>

				<div>
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_estimated()}</p>
					<p class="mt-1 font-mono text-2xl font-semibold tabular-nums">
						{data.stats.totalEstimatedMinutesDue}m
					</p>
				</div>

				<div>
					<p class="text-xs font-medium text-muted-foreground">
						{m.routines_kpi_completed_today()}
					</p>
					<p class="mt-1 font-mono text-2xl font-semibold tabular-nums">
						{data.stats.completedTodayCount}
					</p>
					<p class="mt-0.5 text-xs text-muted-foreground">
						{m.routines_completed_this_week({ count: String(data.stats.completedThisWeekCount) })}
					</p>
				</div>

				<div>
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_on_time()}</p>
					<p
						class="mt-1 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400"
					>
						{data.stats.onTimeRatePercent}%
					</p>
				</div>
			</div>

			<FilterBar
				bind:search={searchQuery}
				searchPlaceholder={m.routines_search_placeholder()}
				groups={data.groups.map((g) => ({
					id: g.id,
					name: g.name,
					color: g.categoryName ? g.categoryColor : undefined
				}))}
				includeStandalone={true}
				bind:selectedGroupId
				tags={data.tags}
				bind:selectedTagId
				bind:selectedFocusLevels
				{hasActiveFilters}
				onReset={clearFilters}
			/>

			{#if dueSessionGroups.length === 0 && filteredStandaloneDue.length === 0}
				<div
					class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed py-14 text-center"
				>
					<CheckCircle2 class="size-8 text-emerald-500" />
					<p class="text-sm font-medium">{m.routines_empty_today()}</p>
				</div>
			{:else}
				<div class="space-y-8">
					{#each dueSessionGroups as summary (summary.groupId)}
						<RoutineSessionGroup
							{summary}
							selectedId={dueNav.selectedId}
							onSelect={(id) => dueNav.select(id)}
							onStartSession={(s) => {
								runnerSession = s;
								runnerOpen = true;
							}}
							onOpenTimer={(r) => routineTimer.openForRoutine(r)}
							onEdit={(r) => {
								editingRoutine = r;
								formOpen = true;
							}}
							onDelete={(r) => (deletingRoutine = r)}
							onEditGroup={openEditGroupById}
						/>
					{/each}

					{#if filteredStandaloneDue.length > 0}
						<section class="space-y-3">
							<div class="flex items-center gap-2">
								<h3 class="text-sm font-semibold tracking-tight">
									{m.routines_standalone_heading()}
								</h3>
								<Badge variant="secondary" class="font-mono tabular-nums">
									{m.today_due_count({ count: String(filteredStandaloneDue.length) })}
								</Badge>
							</div>
							<div class="divide-y divide-border/50 border-t">
								{#each filteredStandaloneDue as routine (routine.id)}
									<RoutineRow
										{routine}
										showCategoryBadge={true}
										selected={dueNav.isSelected(routine.id)}
										onSelect={() => dueNav.select(routine.id)}
										onOpenTimer={(r) => routineTimer.openForRoutine(r)}
										onEdit={(r) => {
											editingRoutine = r;
											formOpen = true;
										}}
										onDelete={(r) => (deletingRoutine = r)}
									/>
								{/each}
							</div>
						</section>
					{/if}
				</div>
			{/if}

			{#if filteredStandaloneUpcoming.length > 0}
				<section class="space-y-2 pt-2">
					<h3 class="text-xs font-medium text-muted-foreground">
						{m.routines_standalone_upcoming({
							label: m.routines_upcoming_soon(),
							count: String(filteredStandaloneUpcoming.length)
						})}
					</h3>
					<div class="divide-y divide-border/50 border-t">
						{#each filteredStandaloneUpcoming as up (up.id)}
							<div class="flex flex-wrap items-center justify-between gap-2 py-2.5">
								<div class="flex min-w-0 items-center gap-2">
									<span
										class="size-2 shrink-0 rounded-full {FOCUS_LEVEL_META[up.focusLevel].dotClass}"
									></span>
									<a href="/routines/{up.id}" class="truncate text-sm font-medium hover:underline">
										{up.name}
									</a>
									<Badge variant="outline" class="font-normal text-muted-foreground">
										{up.daysUntilDue === 1
											? m.nav_tomorrow()
											: m.routines_status_upcoming({ days: String(up.daysUntilDue) })}
									</Badge>
									<span class="font-mono text-xs text-muted-foreground tabular-nums">
										~{up.estimatedMinutes}m
									</span>
								</div>
								<form
									method="POST"
									action="?/pullToToday"
									use:enhance={() => {
										const upId = up.id;
										const upName = up.name;
										return async ({ result, update }) => {
											if (result.type === 'success') {
												toastWithUndo(
													m.routines_pulled_today_toast({ name: upName }),
													() => postJson(`/api/routines/${upId}/clear-schedule`),
													{
														undoSuccessMessage: m.routines_restored_schedule_toast({
															name: upName
														})
													}
												);
											}
											await update();
										};
									}}
								>
									<input type="hidden" name="id" value={up.id} />
									<Button type="submit" variant="outline" size="xs">
										<CalendarPlus class="size-3.5" />
										{m.routines_pull_today()}
									</Button>
								</form>
							</div>
						{/each}
					</div>
				</section>
			{/if}

			{#if data.postponedRoutines.length > 0}
				<section class="space-y-2 pt-2">
					<h3 class="text-xs font-medium text-muted-foreground">
						{m.routines_postponed()} ({data.postponedRoutines.length})
					</h3>
					<div class="divide-y divide-border/50 border-t">
						{#each data.postponedRoutines as pr (pr.id)}
							<div class="flex flex-wrap items-center justify-between gap-2 py-2.5">
								<div class="flex items-center gap-2">
									<a href="/routines/{pr.id}" class="text-sm font-medium hover:underline">
										{pr.name}
									</a>
									<Badge variant="outline" class="font-normal text-muted-foreground">
										{pr.sessionGroup}
									</Badge>
									<span class="font-mono text-xs text-muted-foreground">
										{m.routines_until_date({ date: pr.nextDueDate })}
									</span>
								</div>
								<form
									method="POST"
									action="?/pullToToday"
									use:enhance={() => {
										const prId = pr.id;
										const prName = pr.name;
										return async ({ result, update }) => {
											if (result.type === 'success') {
												toastWithUndo(
													m.routines_brought_back_toast({ name: prName }),
													() => postJson(`/api/routines/${prId}/clear-schedule`),
													{
														undoSuccessMessage: m.routines_restored_schedule_toast({
															name: prName
														})
													}
												);
											}
											await update();
										};
									}}
								>
									<input type="hidden" name="id" value={pr.id} />
									<Button type="submit" variant="outline" size="xs">
										<CalendarPlus class="size-3.5" />
										{m.routines_pull_today()}
									</Button>
								</form>
							</div>
						{/each}
					</div>
				</section>
			{/if}
		</Tabs.Content>

		<Tabs.Content value="all" class="mt-5">
			<RoutineTable
				routines={data.routines}
				groups={data.groups}
				tags={data.tags}
				active={activeTab === 'all'}
				onOpenTimer={(r) => routineTimer.openForRoutine(r)}
				onEdit={(r) => {
					editingRoutine = r;
					formOpen = true;
				}}
				onDelete={(r) => (deletingRoutine = r)}
			/>
		</Tabs.Content>

		<Tabs.Content value="stats" class="mt-5 space-y-6">
			<div
				class="grid grid-cols-2 divide-y divide-border/60 rounded-2xl border bg-card/40 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
			>
				<div class="p-4 sm:p-5">
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_on_time()}</p>
					<p
						class="mt-1.5 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400"
					>
						{data.stats.onTimeRatePercent}%
					</p>
				</div>

				<div class="p-4 sm:p-5">
					<p class="text-xs font-medium text-muted-foreground">
						{m.routines_kpi_completed_month()}
					</p>
					<p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
						{data.stats.completedThisMonthCount}
					</p>
				</div>

				<div class="p-4 sm:p-5">
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_actual_week()}</p>
					<p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
						{formatDuration(data.stats.totalActualSecondsThisWeek)}
					</p>
				</div>

				<div class="p-4 sm:p-5">
					<p class="text-xs font-medium text-muted-foreground">{m.routines_kpi_avg_duration()}</p>
					<p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
						{data.stats.averageDurationMinutes !== null
							? `${data.stats.averageDurationMinutes}m`
							: '—'}
					</p>
				</div>
			</div>

			<ConsistencyHeatmap
				rawCompletions={data.heatmapRawCompletions}
				routines={data.routines.map((r) => ({
					id: r.id,
					name: r.name,
					sessionGroup: r.sessionGroup
				}))}
				todayStr={data.todayStr}
			/>

			<Card.Root>
				<Card.Header class="pb-2">
					<Card.Title class="text-base font-medium">
						{m.routines_chart_group_completions()}
					</Card.Title>
				</Card.Header>
				<Card.Content>
					<RoutineSessionChart data={data.stats.completionsPerGroupWeek} />
				</Card.Content>
			</Card.Root>
		</Tabs.Content>
	</Tabs.Root>
</div>

<RoutineFormDialog
	bind:open={formOpen}
	groups={data.groups}
	categories={data.categories}
	activities={data.activities}
	tags={data.tags}
	editing={editingRoutine}
	onClose={() => {
		formOpen = false;
		editingRoutine = null;
	}}
/>

<RoutineGroupsManagerDialog
	bind:open={groupsManagerOpen}
	groups={data.groups}
	onCreateGroup={() => {
		editingGroup = null;
		groupDialogOpen = true;
	}}
	onEditGroup={(grp) => {
		editingGroup = grp;
		groupDialogOpen = true;
	}}
/>

<RoutineGroupDialog
	bind:open={groupDialogOpen}
	categories={data.categories}
	editing={editingGroup}
	onClose={() => {
		groupDialogOpen = false;
		editingGroup = null;
	}}
/>

<SessionRunnerDialog
	bind:open={runnerOpen}
	session={runnerSession}
	onClose={() => {
		runnerOpen = false;
		runnerSession = null;
	}}
/>

<AlertDialog.Root
	open={deletingRoutine !== null}
	onOpenChange={(v) => {
		if (!v) deletingRoutine = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.routines_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.routines_delete_confirm_desc()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/delete"
				use:enhance={() => {
					return async ({ result, update }) => {
						deletingRoutine = null;
						if (result.type === 'success') toast.success(m.routines_deleted_toast());
						await update();
					};
				}}
			>
				<input type="hidden" name="id" value={deletingRoutine?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
