<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import { toast } from 'svelte-sonner';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import ActivityGroupList, {
		type ActivityCategoryGroup
	} from '#lib/components/activities/ActivityGroupList.svelte';
	import ActivityFormDialog from '#lib/components/activities/ActivityFormDialog.svelte';
	import FilterBar from '#lib/components/shared/FilterBar.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { pomodoro } from '#lib/stores/pomodoro.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation } from '#lib/stores/list-navigation.svelte.js';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import type { ActivitySummaryItem } from '#lib/server/services/activity.service.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let search = $state('');
	let selectedCategory = $state<string>('all');
	let selectedFocusLevels = $state<FocusLevel[]>([]);
	let selectedTagId = $state<string>('all');
	let showArchived = $state(false);
	let dialogOpen = $state(false);
	let editing = $state<ActivitySummaryItem | null>(null);
	let deleting = $state<ActivitySummaryItem | null>(null);

	let hasActiveSession = $derived(data.activities.some((a) => a.activeSessionStartAt !== null));
	let nowMs = $derived(hasActiveSession ? liveClock.nowMs : 0);

	let hasActiveFilters = $derived(
		search.trim() !== '' ||
			selectedCategory !== 'all' ||
			selectedFocusLevels.length > 0 ||
			selectedTagId !== 'all'
	);

	function clearFilters() {
		search = '';
		selectedCategory = 'all';
		selectedFocusLevels = [];
		selectedTagId = 'all';
	}

	let filteredActivities = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return data.activities.filter((a) => {
			if (!showArchived && a.archivedAt !== null) return false;
			if (selectedCategory !== 'all') {
				if (selectedCategory === 'uncategorized' && a.categoryId !== null) return false;
				if (selectedCategory !== 'uncategorized' && a.categoryId !== selectedCategory) return false;
			}
			if (selectedFocusLevels.length > 0 && !selectedFocusLevels.includes(a.focusLevel)) {
				return false;
			}
			if (selectedTagId !== 'all' && !a.tags.some((t) => t.id === selectedTagId)) return false;
			if (q) {
				const haystack =
					`${a.name} ${a.description ?? ''} ${a.categoryName ?? ''} ${a.tags.map((t) => t.name).join(' ')} ${a.openTodos.map((t) => t.title).join(' ')}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});
	});

	let groupedActivities = $derived.by<ActivityCategoryGroup[]>(() => {
		const groupsByKey: Record<string, ActivityCategoryGroup> = {};
		for (const act of filteredActivities) {
			const key = act.categoryId ?? '__uncategorized__';
			let grp = groupsByKey[key];
			if (!grp) {
				grp = {
					key,
					name: act.categoryName ?? m.common_uncategorized(),
					color: act.categoryColor,
					weekSeconds: 0,
					items: []
				};
				groupsByKey[key] = grp;
			}
			grp.weekSeconds += act.weekSeconds;
			grp.items.push(act);
		}
		return Object.values(groupsByKey).sort((a, b) => {
			if (a.key === '__uncategorized__') return 1;
			if (b.key === '__uncategorized__') return -1;
			return a.name.localeCompare(b.name);
		});
	});

	let selectableActivities = $derived(groupedActivities.flatMap((g) => g.items));

	async function toggleActivityFavorite(activity: ActivitySummaryItem) {
		const res = await fetch(`/api/activities/${activity.id}/favorite`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{}'
		});
		if (res.ok) {
			const json = await res.json().catch(() => ({}));
			toast(
				json.isFavorite
					? m.activities_pinned_toast({ name: activity.name })
					: m.activities_unpinned_toast({ name: activity.name })
			);
			await invalidateAll();
		} else {
			toast.error(m.activities_favorite_error());
		}
	}

	function toggleActivityTimer(activity: ActivitySummaryItem) {
		if (activity.archivedAt) return;
		if (activity.activeSessionStartAt !== null) {
			void timerFlow.requestStopByActivityId(activity.id, activity.name);
		} else {
			void timerFlow.requestStart({
				activityId: activity.id,
				activityName: activity.name,
				focusLevel: activity.focusLevel,
				openTodos: activity.openTodos
			});
		}
	}

	const actNav = createListNavigation({
		getItems: () => selectableActivities,
		getId: (a) => a.id,
		onOpen: (a) => {
			void goto(`/activities/${a.id}`);
		}
	});

	useShortcuts({
		'page.create': {
			run: () => {
				editing = null;
				dialogOpen = true;
			},
			label: () => m.activities_new()
		}
	});

	useShortcuts(
		{
			'workspace.timer': {
				run: () => {
					if (actNav.selectedItem) toggleActivityTimer(actNav.selectedItem);
				},
				when: () => Boolean(actNav.selectedItem && !actNav.selectedItem.archivedAt)
			},
			'workspace.countdown': {
				run: () => {
					const act = actNav.selectedItem;
					if (act) {
						void pomodoro.startDirect({
							activityId: act.id,
							activityName: act.name,
							focusLevel: act.focusLevel,
							openTodos: act.openTodos,
							defaultMinutes: act.defaultEstimatedMinutes ?? 25
						});
					}
				},
				when: () => Boolean(actNav.selectedItem && !actNav.selectedItem.archivedAt)
			},
			'workspace.edit': () => {
				if (actNav.selectedItem) {
					editing = actNav.selectedItem;
					dialogOpen = true;
				}
			},
			'activities.favorite': () => {
				if (actNav.selectedItem) void toggleActivityFavorite(actNav.selectedItem);
			}
		},
		{ when: () => actNav.selectedItem !== null }
	);
</script>

<svelte:head>
	<title>{m.activities_title()} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">{m.activities_title()}</h1>
			<p class="text-sm text-muted-foreground">{m.activities_subtitle()}</p>
		</div>
		<Button
			onclick={() => {
				editing = null;
				dialogOpen = true;
			}}
		>
			<Plus class="size-4" />
			{m.activities_new()}
			<ShortcutHint
				id="page.create"
				variant="kbd"
				class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
			/>
		</Button>
	</div>

	<FilterBar
		bind:search
		searchPlaceholder={m.common_search()}
		categories={data.categories}
		includeUncategorized={true}
		bind:selectedCategoryId={selectedCategory}
		tags={data.tags}
		bind:selectedTagId
		bind:selectedFocusLevels
		{hasActiveFilters}
		onReset={clearFilters}
	>
		{#snippet trailing()}
			<div class="flex items-center gap-2">
				<Switch id="show-archived" bind:checked={showArchived} />
				<Label for="show-archived" class="text-sm text-muted-foreground">
					{m.common_show_archived()}
				</Label>
			</div>
		{/snippet}
	</FilterBar>

	{#if groupedActivities.length === 0}
		<Card.Root class="border-dashed">
			<Card.Content class="flex flex-col items-center justify-center gap-3 py-14 text-center">
				<div class="flex size-10 items-center justify-center rounded-lg bg-muted">
					<ListChecks class="size-5 text-muted-foreground" />
				</div>
				<div class="space-y-1">
					<p class="text-sm font-medium">{m.activities_empty_title()}</p>
					<p class="text-sm text-muted-foreground">{m.activities_empty_desc()}</p>
				</div>
				<Button
					size="sm"
					variant="outline"
					onclick={() => {
						editing = null;
						dialogOpen = true;
					}}
				>
					<Plus class="size-4" />
					{m.activities_new()}
				</Button>
			</Card.Content>
		</Card.Root>
	{:else}
		<ActivityGroupList
			groups={groupedActivities}
			{nowMs}
			selectedId={actNav.selectedId}
			onSelect={(id) => actNav.select(id)}
			onEdit={(a) => {
				editing = a;
				dialogOpen = true;
			}}
			onDelete={(a) => (deleting = a)}
		/>
	{/if}
</div>

<ActivityFormDialog
	bind:open={dialogOpen}
	categories={data.categories}
	tags={data.tags}
	{editing}
	onClose={() => {
		dialogOpen = false;
		editing = null;
	}}
/>

<AlertDialog.Root
	open={deleting !== null}
	onOpenChange={(v) => {
		if (!v) deleting = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.activities_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.activities_delete_confirm_desc()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/delete"
				use:enhance={() => {
					return async ({ result, update }) => {
						deleting = null;
						if (result.type === 'success') toast.success(m.activities_deleted_toast());
						await update();
					};
				}}
			>
				<input type="hidden" name="id" value={deleting?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
