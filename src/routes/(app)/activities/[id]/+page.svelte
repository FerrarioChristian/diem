<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Clock from '@lucide/svelte/icons/clock';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Star from '@lucide/svelte/icons/star';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import ActivityFormDialog from '#lib/components/activities/ActivityFormDialog.svelte';
	import ActivityTrendChart from '#lib/components/activities/ActivityTrendChart.svelte';
	import ActivityTodosPanel from '#lib/components/activities/ActivityTodosPanel.svelte';
	import SessionHistoryTable from '#lib/components/activities/SessionHistoryTable.svelte';
	import ManualSessionDialog from '#lib/components/activities/ManualSessionDialog.svelte';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import DurationCalibrationHint from '#lib/components/shared/DurationCalibrationHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { formatClock, formatDuration } from '#lib/utils/duration.js';
	import { patchJson, postJson } from '#lib/client/toast.js';
	import { toggleActivityFavorite } from '#lib/client/schedule-actions.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type {
		ActivitySessionRow,
		ActivitySessionsPage
	} from '#lib/server/services/activity.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let editActivityOpen = $state(false);
	let deleteActivityOpen = $state(false);
	let sessionDialogOpen = $state(false);
	let editingSession = $state<ActivitySessionRow | null>(null);
	let deletingSession = $state<ActivitySessionRow | null>(null);
	let togglingFav = $state(false);
	let archiving = $state(false);
	let calibrating = $state(false);
	let loadingMoreSessions = $state(false);
	let extraSessionsState = $state<{
		baseKey: string;
		items: ActivitySessionRow[];
		totalCount: number;
		hasMore: boolean;
	}>({ baseKey: '', items: [], totalCount: 0, hasMore: false });

	let sessionsBaseKey = $derived(
		`${data.activity.id}:${data.activity.totalSessionCount}:${data.activity.sessions.length}:${data.activity.sessions[0]?.id ?? ''}`
	);

	let displayedSessions = $derived.by(() => {
		if (extraSessionsState.baseKey !== sessionsBaseKey || extraSessionsState.items.length === 0) {
			return data.activity.sessions;
		}
		const seen = new Set(data.activity.sessions.map((s) => s.id));
		return [...data.activity.sessions, ...extraSessionsState.items.filter((s) => !seen.has(s.id))];
	});

	let totalSessionCount = $derived(
		extraSessionsState.baseKey === sessionsBaseKey
			? extraSessionsState.totalCount
			: data.activity.totalSessionCount
	);

	let hasMoreSessions = $derived(
		extraSessionsState.baseKey === sessionsBaseKey
			? extraSessionsState.hasMore
			: data.activity.hasMoreSessions
	);

	async function loadMoreSessions() {
		if (loadingMoreSessions || !hasMoreSessions) return;
		loadingMoreSessions = true;
		const keyAtStart = sessionsBaseKey;
		const offset = displayedSessions.length;
		try {
			const res = await fetch(
				`/api/activities/${data.activity.id}/sessions?limit=30&offset=${offset}`
			);
			if (!res.ok) {
				toast.error(m.common_action_failed());
				return;
			}
			const page = (await res.json()) as ActivitySessionsPage;
			if (sessionsBaseKey !== keyAtStart) return;
			const prevItems = extraSessionsState.baseKey === keyAtStart ? extraSessionsState.items : [];
			extraSessionsState = {
				baseKey: keyAtStart,
				items: [...prevItems, ...page.sessions],
				totalCount: page.totalCount,
				hasMore: page.hasMore
			};
		} catch {
			toast.error(m.common_action_failed());
		} finally {
			loadingMoreSessions = false;
		}
	}

	async function handleCalibrateEstimate(minutes: number) {
		if (calibrating) return;
		calibrating = true;
		try {
			const ok = await patchJson(`/api/activities/${data.activity.id}/estimate`, {
				defaultEstimatedMinutes: minutes
			});
			if (ok) {
				await invalidateAll();
				toast.success(m.routines_calibrated_toast({ minutes: String(minutes) }));
			}
		} finally {
			calibrating = false;
		}
	}

	async function handleToggleArchive() {
		if (archiving) return;
		archiving = true;
		const isRestoring = Boolean(data.activity.archivedAt);
		try {
			const ok = await postJson(`/api/activities/${data.activity.id}/archive`, {
				archived: !isRestoring
			});
			if (ok) {
				toast.success(isRestoring ? m.activities_restored_toast() : m.activities_archived_toast());
				await invalidateAll();
			}
		} finally {
			archiving = false;
		}
	}

	async function handleToggleFavorite() {
		if (togglingFav) return;
		togglingFav = true;
		try {
			await toggleActivityFavorite(data.activity.id, data.activity.name);
		} finally {
			togglingFav = false;
		}
	}

	let focus = $derived(getFocusMeta(data.activity.focusLevel));
	let isRunning = $derived(data.activity.activeSessionStartAt !== null);
	let openTodosCompact = $derived(
		data.activity.todos
			.filter((t) => t.status !== 'DONE')
			.map((t) => ({
				id: t.id,
				title: t.title,
				estimatedMinutes: t.estimatedMinutes,
				plannedDate: t.plannedDate
			}))
	);
	let nowMs = $derived(isRunning ? liveClock.nowMs : 0);
	let liveElapsed = $derived(
		data.activity.activeSessionStartAt
			? Math.max(
					0,
					Math.floor((nowMs - new Date(data.activity.activeSessionStartAt).getTime()) / 1000)
				)
			: 0
	);

	const headerMenuEntries = $derived.by<ActionMenuInput[]>(() => [
		{
			label: data.activity.isFavorite ? m.today_unpin_quick_start() : m.today_pin_quick_start(),
			icon: Star,
			iconClass: data.activity.isFavorite ? 'fill-amber-400 text-amber-400' : '',
			shortcut: 'activities.favorite',
			onSelect: () => void handleToggleFavorite()
		},
		{
			label: m.activity_details_add_session(),
			icon: Plus,
			onSelect: () => {
				editingSession = null;
				sessionDialogOpen = true;
			}
		},
		{
			label: m.common_edit(),
			icon: Pencil,
			shortcut: 'workspace.edit',
			onSelect: () => (editActivityOpen = true)
		},
		{
			label: data.activity.archivedAt ? m.common_restore() : m.common_archive(),
			icon: data.activity.archivedAt ? ArchiveRestore : Archive,
			onSelect: () => void handleToggleArchive()
		},
		{ type: 'separator' },
		{
			label: m.common_delete(),
			icon: Trash2,
			variant: 'destructive',
			onSelect: () => (deleteActivityOpen = true)
		}
	]);

	useShortcuts({
		'workspace.edit': {
			run: () => {
				editActivityOpen = true;
			},
			label: () => m.activities_edit()
		},
		'activities.favorite': () => {
			void handleToggleFavorite();
		},
		'workspace.timer': {
			run: () => {
				const running = timerFlow.activeSessions.find((s) => s.activityId === data.activity.id);
				if (running) {
					timerDialog.openForActiveSession(running);
				} else {
					timerDialog.openForActivity({
						activityId: data.activity.id,
						title: data.activity.name,
						focusLevel: data.activity.focusLevel,
						openTodos: openTodosCompact,
						defaultMinutes: data.activity.defaultEstimatedMinutes ?? 25
					});
				}
			},
			when: () => !data.activity.archivedAt
		}
	});
</script>

<svelte:head>
	<title>{data.activity.name} · {m.app_name()}</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<header class="flex flex-col gap-3">
		<a
			href="/activities"
			class="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
		>
			<ArrowLeft class="size-3.5" />
			{m.nav_activities()}
		</a>

		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="flex min-w-0 flex-1 flex-col gap-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<span class="size-2.5 shrink-0 rounded-full {focus.dotClass}" title={focus.label}></span>
					<h1 class="text-2xl font-semibold tracking-tight">{data.activity.name}</h1>

					{#if data.activity.archivedAt}
						<Badge variant="secondary" class="h-5 px-1.5 text-xs font-normal">
							{m.routines_archived_badge()}
						</Badge>
					{/if}
				</div>

				{#if data.activity.description}
					<p class="max-w-2xl text-sm text-muted-foreground">{data.activity.description}</p>
				{/if}

				<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					{#if data.activity.categoryName}
						<span class="inline-flex items-center gap-1">
							<CategoryIcon icon={data.activity.categoryIcon} class="size-3 opacity-75" />
							{data.activity.categoryName}
						</span>
					{/if}

					<span>{focus.label}</span>

					{#if data.activity.defaultEstimatedMinutes}
						<span class="inline-flex items-center gap-1 tabular-nums">
							<Clock class="size-3 opacity-75" />
							~{data.activity.defaultEstimatedMinutes}m
						</span>
					{/if}

					{#each data.activity.tags as tag (tag.id)}
						<span class="inline-flex items-center gap-0.5 opacity-85">
							<Hash class="size-2.5 opacity-70" />{tag.name}
						</span>
					{/each}
				</div>
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{#if isRunning}
					<button
						type="button"
						onclick={() => {
							const running = timerFlow.activeSessions.find(
								(s) => s.activityId === data.activity.id
							);
							if (running) timerDialog.openForActiveSession(running);
						}}
						class="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-700 tabular-nums transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
						title={m.timer_dialog_title()}
					>
						<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
						{formatClock(liveElapsed)}
						{#if data.activity.activeTodoTitle}
							<span class="max-w-36 truncate font-normal opacity-80">
								· {data.activity.activeTodoTitle}
							</span>
						{/if}
					</button>
					<Button
						variant="destructive"
						size="sm"
						disabled={timerFlow.busy}
						onclick={() => timerFlow.requestStopByActivityId(data.activity.id, data.activity.name)}
					>
						<Square class="size-3.5 fill-current" />
						{m.dashboard_stop_tracking()}
					</Button>
				{:else if data.activity.archivedAt}
					<Button
						variant="outline"
						size="sm"
						disabled={archiving}
						onclick={() => void handleToggleArchive()}
					>
						<ArchiveRestore class="size-3.5" />
						{m.common_restore()}
					</Button>
				{:else}
					<Button
						size="sm"
						disabled={timerFlow.busy}
						onclick={() =>
							timerDialog.openForActivity({
								activityId: data.activity.id,
								title: data.activity.name,
								focusLevel: data.activity.focusLevel,
								openTodos: openTodosCompact,
								defaultMinutes: data.activity.defaultEstimatedMinutes ?? 25
							})}
					>
						<Play class="size-3.5" />
						{m.routines_timer()}
					</Button>
				{/if}

				<Button
					variant="outline"
					size="icon-sm"
					disabled={togglingFav}
					onclick={handleToggleFavorite}
					title={data.activity.isFavorite ? m.today_unpin_quick_start() : m.today_pin_quick_start()}
					aria-label={data.activity.isFavorite
						? m.today_unpin_quick_start()
						: m.today_pin_quick_start()}
				>
					<Star
						class="size-4 {data.activity.isFavorite
							? 'fill-amber-400 text-amber-400'
							: 'text-muted-foreground'}"
					/>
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
						<ActionMenuItems variant="dropdown" entries={headerMenuEntries} />
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-x-6 gap-y-3 py-1 sm:grid-cols-4">
		<div>
			<p class="text-xs text-muted-foreground">{m.activity_details_stats_week()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{formatDuration(data.activity.stats.last7Days.totalSeconds)}
			</p>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.activity_details_daily_avg()}:
				{formatDuration(data.activity.stats.last7Days.dailyAverageSeconds)}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.activity_details_stats_month()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{formatDuration(data.activity.stats.last30Days.totalSeconds)}
			</p>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.activity_details_daily_avg()}:
				{formatDuration(data.activity.stats.last30Days.dailyAverageSeconds)}
			</p>
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.activity_details_session_avg()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{formatDuration(data.activity.stats.last30Days.sessionAverageSeconds)}
			</p>
			{#if data.activity.calibration?.shouldSuggest}
				<div class="mt-1">
					<DurationCalibrationHint
						calibration={data.activity.calibration}
						variant="button"
						disabled={calibrating}
						onApply={(mins) => void handleCalibrateEstimate(mins)}
					/>
				</div>
			{:else}
				<p class="text-xs text-muted-foreground tabular-nums">
					{m.activity_details_stats_week()}:
					{formatDuration(data.activity.stats.last7Days.sessionAverageSeconds)}
				</p>
			{/if}
		</div>

		<div>
			<p class="text-xs text-muted-foreground">{m.activity_details_all_time()}</p>
			<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums">
				{formatDuration(data.activity.stats.allTimeTotalSeconds)}
			</p>
			<p class="text-xs text-muted-foreground tabular-nums">
				{m.activity_details_sessions_count({ count: String(totalSessionCount) })}
			</p>
		</div>
	</section>

	<div class="grid items-start gap-8 lg:grid-cols-12">
		<div class="min-w-0 lg:col-span-7">
			<ActivityTodosPanel
				activityId={data.activity.id}
				activityName={data.activity.name}
				activityFocusLevel={data.activity.focusLevel}
				activeTodoId={data.activity.activeTodoId}
				todos={data.activity.todos}
			/>
		</div>

		<Card.Root class="lg:col-span-5">
			<Card.Header class="pb-2">
				<Card.Title class="text-sm font-semibold">
					{m.activity_details_trend_title()}
				</Card.Title>
			</Card.Header>
			<Card.Content>
				<ActivityTrendChart
					data={data.activity.stats.dailyTrend14Days}
					categoryColor={data.activity.categoryColor}
				/>
			</Card.Content>
		</Card.Root>
	</div>

	<section class="flex flex-col gap-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<h2 class="text-base font-semibold tracking-tight">
					{m.activity_details_sessions_title()}
				</h2>
				{#if totalSessionCount > 0}
					<span class="text-xs text-muted-foreground tabular-nums">
						{totalSessionCount}
					</span>
				{/if}
			</div>
			<Button
				size="sm"
				variant="outline"
				onclick={() => {
					editingSession = null;
					sessionDialogOpen = true;
				}}
			>
				<Plus class="size-4" />
				{m.activity_details_add_session()}
			</Button>
		</div>

		<SessionHistoryTable
			activityId={data.activity.id}
			sessions={displayedSessions}
			totalCount={totalSessionCount}
			hasMore={hasMoreSessions}
			loadingMore={loadingMoreSessions}
			onLoadMore={() => void loadMoreSessions()}
			{nowMs}
			onEdit={(s) => {
				editingSession = s;
				sessionDialogOpen = true;
			}}
			onDelete={(s) => (deletingSession = s)}
		/>
	</section>
</div>

<ActivityFormDialog
	bind:open={editActivityOpen}
	categories={data.categories}
	tags={data.tags}
	editing={data.activity}
	onClose={() => (editActivityOpen = false)}
/>

<ManualSessionDialog
	bind:open={sessionDialogOpen}
	todos={data.activity.todos.map((t) => ({ id: t.id, title: t.title }))}
	editing={editingSession}
	onClose={() => {
		sessionDialogOpen = false;
		editingSession = null;
	}}
/>

<AlertDialog.Root bind:open={deleteActivityOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{m.activity_details_delete_title({ name: data.activity.name })}
			</AlertDialog.Title>
			<AlertDialog.Description>
				{m.activity_details_delete_desc()}
			</AlertDialog.Description>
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

<AlertDialog.Root
	open={deletingSession !== null}
	onOpenChange={(v) => {
		if (!v) deletingSession = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.activity_details_delete_session_title()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.activity_details_delete_session_desc()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/deleteSession"
				use:enhance={() => {
					return async ({ result, update }) => {
						deletingSession = null;
						if (result.type === 'success') {
							toast.success(m.activity_details_session_deleted_toast());
						}
						await update();
					};
				}}
			>
				<input type="hidden" name="sessionId" value={deletingSession?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
