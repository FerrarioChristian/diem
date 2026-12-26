<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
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
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import ActivityFormDialog from '#lib/components/activities/ActivityFormDialog.svelte';
	import ActivityTrendChart from '#lib/components/activities/ActivityTrendChart.svelte';
	import ActivityTodosPanel from '#lib/components/activities/ActivityTodosPanel.svelte';
	import SessionHistoryTable from '#lib/components/activities/SessionHistoryTable.svelte';
	import ManualSessionDialog from '#lib/components/activities/ManualSessionDialog.svelte';
	import DurationCalibrationHint from '#lib/components/shared/DurationCalibrationHint.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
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

	let color = $derived(getCategoryColor(data.activity.categoryColor));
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

<div class="space-y-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="space-y-2">
			<div class="flex flex-wrap items-center gap-2.5">
				<h1 class="text-2xl font-semibold tracking-tight">{data.activity.name}</h1>
				{#if data.activity.categoryName}
					<Badge variant="outline" class="gap-1.5 font-normal {color.badgeClass}">
						<span class="size-1.5 rounded-full {color.dotClass}"></span>
						{data.activity.categoryName}
					</Badge>
				{/if}
				<Badge variant="outline" class="gap-1.5 font-normal {focus.badgeClass}">
					<span class="size-1.5 rounded-full {focus.dotClass}"></span>
					{focus.label}
				</Badge>
				{#each data.activity.tags as tag (tag.id)}
					<Badge
						variant="outline"
						class="gap-1 font-normal {getCategoryColor(tag.color).badgeClass}"
					>
						<Hash class="size-3 opacity-70" />
						{tag.name}
					</Badge>
				{/each}
			</div>
			{#if data.activity.description}
				<p class="max-w-2xl text-sm text-muted-foreground">{data.activity.description}</p>
			{/if}
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if isRunning}
				<button
					type="button"
					onclick={() => {
						const running = timerFlow.activeSessions.find((s) => s.activityId === data.activity.id);
						if (running) timerDialog.openForActiveSession(running);
					}}
					class="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-mono text-sm font-medium text-emerald-700 tabular-nums transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
					title={m.timer_dialog_title()}
				>
					<span class="size-2 animate-pulse rounded-full bg-emerald-500"></span>
					{formatClock(liveElapsed)}
					{#if data.activity.activeTodoTitle}
						<span class="max-w-36 truncate font-sans text-xs font-normal opacity-80">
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
					<DropdownMenu.Item onclick={handleToggleFavorite}>
						<Star
							class="size-4 {data.activity.isFavorite ? 'fill-amber-400 text-amber-400' : ''}"
						/>
						{data.activity.isFavorite ? m.today_unpin_quick_start() : m.today_pin_quick_start()}
						<DropdownMenu.Shortcut>
							<ShortcutHint id="activities.favorite" variant="menu" />
						</DropdownMenu.Shortcut>
					</DropdownMenu.Item>
					<DropdownMenu.Item
						onclick={() => {
							editingSession = null;
							sessionDialogOpen = true;
						}}
					>
						<Plus class="size-4" />
						{m.activity_details_add_session()}
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => (editActivityOpen = true)}>
						<Pencil class="size-4" />
						{m.common_edit()}
						<DropdownMenu.Shortcut>
							<ShortcutHint id="workspace.edit" variant="menu" />
						</DropdownMenu.Shortcut>
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => void handleToggleArchive()}>
						{#if data.activity.archivedAt}
							<ArchiveRestore class="size-4" />
							{m.common_restore()}
						{:else}
							<Archive class="size-4" />
							{m.common_archive()}
						{/if}
					</DropdownMenu.Item>
					<DropdownMenu.Separator />
					<DropdownMenu.Item variant="destructive" onclick={() => (deleteActivityOpen = true)}>
						<Trash2 class="size-4" />
						{m.common_delete()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	</div>

	<div
		class="grid divide-y divide-border/60 rounded-2xl border bg-card/40 md:grid-cols-2 md:divide-x md:divide-y-0"
	>
		<div class="space-y-3 p-5">
			<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
				{m.activity_details_stats_week()}
			</p>
			<div class="grid grid-cols-3 gap-4">
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_total()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last7Days.totalSeconds)}
					</p>
				</div>
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_session_avg()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last7Days.sessionAverageSeconds)}
					</p>
				</div>
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_daily_avg()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last7Days.dailyAverageSeconds)}
					</p>
				</div>
			</div>
		</div>

		<div class="space-y-3 p-5">
			<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
				{m.activity_details_stats_month()}
			</p>
			<div class="grid grid-cols-3 gap-4">
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_total()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last30Days.totalSeconds)}
					</p>
				</div>
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_session_avg()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last30Days.sessionAverageSeconds)}
					</p>
					{#if data.activity.calibration?.shouldSuggest}
						<div class="mt-1.5">
							<DurationCalibrationHint
								calibration={data.activity.calibration}
								variant="button"
								disabled={calibrating}
								onApply={(mins) => void handleCalibrateEstimate(mins)}
							/>
						</div>
					{/if}
				</div>
				<div>
					<p class="text-xs text-muted-foreground">{m.activity_details_daily_avg()}</p>
					<p class="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums">
						{formatDuration(data.activity.stats.last30Days.dailyAverageSeconds)}
					</p>
				</div>
			</div>
		</div>
	</div>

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

		<section class="rounded-2xl border bg-card/30 p-5 lg:col-span-5">
			<h2 class="mb-4 text-sm font-semibold tracking-tight">{m.activity_details_trend_title()}</h2>
			<ActivityTrendChart
				data={data.activity.stats.dailyTrend14Days}
				categoryColor={data.activity.categoryColor}
			/>
		</section>
	</div>

	<section class="space-y-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="text-base font-semibold tracking-tight">{m.activity_details_sessions_title()}</h2>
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
		<div>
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
		</div>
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
