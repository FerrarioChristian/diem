<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Check from '@lucide/svelte/icons/check';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import Timer from '@lucide/svelte/icons/timer';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Search from '@lucide/svelte/icons/search';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation, SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { fuzzyFilter, type FuzzyKey } from '#lib/utils/fuzzy.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { formatRecurrenceLabel } from '#lib/utils/i18n.js';
	import { FOCUS_LEVELS, FOCUS_LEVEL_META, getFocusMeta, type FocusLevel } from '#lib/ui/focus.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import type { RoutineGroupView } from '#lib/server/services/routine-group.service.js';
	import type { RoutineView } from '#lib/server/services/routine.service.js';
	import type { TagRef } from '#lib/server/services/tag.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		routines: RoutineView[];
		archivedRoutines?: RoutineView[];
		groups: RoutineGroupView[];
		tags?: TagRef[];
		active?: boolean;
		onOpenTimer: (routine: RoutineView) => void;
		onEdit: (routine: RoutineView) => void;
		onDelete: (routine: RoutineView) => void;
	}

	let {
		routines,
		archivedRoutines = [],
		groups,
		tags = [],
		active = true,
		onOpenTimer,
		onEdit,
		onDelete
	}: Props = $props();
	let search = $state('');
	let searchInputEl = $state<HTMLInputElement | null>(null);
	let searchFocused = $state(false);
	let ignoreNextSlash = false;
	let selectedGroupId = $state<string>('all');
	let selectedFocus = $state<'all' | FocusLevel>('all');
	let selectedTagId = $state<string>('all');
	let showArchived = $state(false);

	let groupOptions = $derived<ComboboxOption[]>([
		{ value: 'all', label: m.common_all_groups() },
		{ value: '__standalone__', label: m.common_standalone_no_group() },
		...groups.map((g) => ({
			value: g.id,
			label: g.name,
			dotClass: g.categoryName ? getCategoryColor(g.categoryColor).dotClass : undefined,
			keywords: g.categoryName ? [g.categoryName] : undefined
		}))
	]);

	let tagOptions = $derived<ComboboxOption[]>([
		{ value: 'all', label: m.common_all_tags() },
		...tags.map((t) => ({
			value: t.id,
			label: `#${t.name}`,
			dotClass: getCategoryColor(t.color).dotClass,
			keywords: [t.name]
		}))
	]);

	let selectedFocusLabel = $derived(
		selectedFocus === 'all' ? m.common_all_focus_levels() : FOCUS_LEVEL_META[selectedFocus].label
	);

	let hasActiveFilters = $derived(
		search.trim() !== '' ||
			selectedGroupId !== 'all' ||
			selectedFocus !== 'all' ||
			selectedTagId !== 'all'
	);

	function clearFilters() {
		search = '';
		selectedGroupId = 'all';
		selectedFocus = 'all';
		selectedTagId = 'all';
	}

	const ROUTINE_TABLE_FUZZY_KEYS: FuzzyKey<RoutineView>[] = [
		{ name: 'name', weight: 3, get: (r) => r.name },
		{ name: 'sessionGroup', weight: 1.5, get: (r) => r.sessionGroup },
		{ name: 'category', weight: 1.5, get: (r) => r.categoryName },
		{ name: 'tags', weight: 1.5, get: (r) => r.tags.map((t) => t.name) },
		{ name: 'description', weight: 1, get: (r) => r.description }
	];

	let filtered = $derived.by(() => {
		const source = showArchived ? [...routines, ...archivedRoutines] : routines;
		const base = source.filter((r) => {
			if (selectedGroupId === '__standalone__') {
				if (r.groupIds.length > 0) return false;
			} else if (selectedGroupId !== 'all') {
				if (!r.groupIds.includes(selectedGroupId)) return false;
			}
			if (selectedFocus !== 'all' && r.focusLevel !== selectedFocus) return false;
			if (selectedTagId !== 'all' && !r.tags.some((t) => t.id === selectedTagId)) return false;
			return true;
		});
		return fuzzyFilter(base, search, { keys: ROUTINE_TABLE_FUZZY_KEYS });
	});

	const pendingRoutineIds = new SvelteSet<string>();
	let postponeTarget = $state<RoutineView | null>(null);
	let postponeDialogDate = $state('');

	async function triggerRowAction(
		type: 'complete' | 'undo' | 'postpone' | 'skip' | 'pullToToday',
		routine: RoutineView,
		untilDate = ''
	) {
		if (pendingRoutineIds.has(routine.id)) return;
		pendingRoutineIds.add(routine.id);
		try {
			let ok = false;
			if (type === 'complete') {
				ok = await postJson(`/api/routines/${routine.id}/complete`);
			} else if (type === 'undo') {
				ok = await postJson(`/api/routines/${routine.id}/undo`);
			} else if (type === 'postpone') {
				ok = await postJson(`/api/routines/${routine.id}/postpone`, {
					untilDate: untilDate || undefined
				});
			} else if (type === 'skip') {
				ok = await postJson(`/api/routines/${routine.id}/skip`);
			} else {
				ok = await postJson(`/api/routines/${routine.id}/pull`);
			}
			if (!ok) {
				toast.error(m.common_action_failed());
				return;
			}
			if (type === 'postpone') postponeTarget = null;
			await invalidateAll();
			if (type === 'complete') {
				toastWithUndo(
					m.routines_completed_toast({ name: routine.name }),
					() => postJson(`/api/routines/${routine.id}/undo`),
					{ undoSuccessMessage: m.routines_undid_toast({ name: routine.name }) }
				);
			} else if (type === 'undo') {
				toast(m.routines_undid_label_toast({ name: routine.name }));
			} else if (type === 'postpone') {
				toastWithUndo(
					untilDate
						? m.routines_postponed_date_toast({ name: routine.name, date: untilDate })
						: m.routines_postponed_tomorrow_toast({ name: routine.name }),
					() => postJson(`/api/routines/${routine.id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_today_toast({ name: routine.name }) }
				);
			} else if (type === 'skip') {
				toastWithUndo(
					m.routines_skipped_toast({ name: routine.name }),
					() => postJson(`/api/routines/${routine.id}/clear-schedule`),
					{ undoSuccessMessage: m.common_restored_toast({ title: routine.name }) }
				);
			} else if (type === 'pullToToday') {
				toastWithUndo(
					m.routines_pulled_today_toast({ name: routine.name }),
					() => postJson(`/api/routines/${routine.id}/clear-schedule`),
					{ undoSuccessMessage: m.routines_restored_schedule_toast({ name: routine.name }) }
				);
			}
		} catch {
			toast.error(m.common_action_failed());
		} finally {
			pendingRoutineIds.delete(routine.id);
		}
	}

	async function toggleArchive(routine: RoutineView, archived: boolean) {
		if (pendingRoutineIds.has(routine.id)) return;
		pendingRoutineIds.add(routine.id);
		try {
			const ok = await postJson(`/api/routines/${routine.id}/archive`, { archived });
			if (!ok) {
				toast.error(m.common_action_failed());
				return;
			}
			await invalidateAll();
			if (archived) {
				toastWithUndo(
					m.routines_archived_toast({ name: routine.name }),
					() => postJson(`/api/routines/${routine.id}/archive`, { archived: false }),
					{ undoSuccessMessage: m.routines_restored_archive_toast({ name: routine.name }) }
				);
			} else {
				toast.success(m.routines_restored_archive_toast({ name: routine.name }));
			}
		} catch {
			toast.error(m.common_action_failed());
		} finally {
			pendingRoutineIds.delete(routine.id);
		}
	}

	const tableNav = createListNavigation({
		getItems: () => filtered,
		getId: (r) => r.id,
		onOpen: (r) => {
			void goto(`/routines/${r.id}`);
		},
		when: () => active
	});

	useShortcuts(
		{
			'page.focusSearch': () => {
				ignoreNextSlash = true;
				requestAnimationFrame(() => {
					searchInputEl?.focus();
					searchInputEl?.select();
					setTimeout(() => {
						ignoreNextSlash = false;
					}, 50);
				});
			}
		},
		{ when: () => active }
	);

	function handleSearchInput(event: Event) {
		if (!ignoreNextSlash) return;
		ignoreNextSlash = false;
		const input = event.currentTarget as HTMLInputElement;
		if (input.value === '/') {
			search = '';
			input.value = '';
		}
	}

	useShortcuts(
		{
			'workspace.timer': {
				run: () => {
					if (tableNav.selectedItem) onOpenTimer(tableNav.selectedItem);
				},
				when: () => Boolean(tableNav.selectedItem && tableNav.selectedItem.archivedAt === null)
			},
			'routines.complete': {
				run: () => {
					if (tableNav.selectedItem) void triggerRowAction('complete', tableNav.selectedItem);
				},
				when: () =>
					Boolean(
						tableNav.selectedItem &&
						tableNav.selectedItem.archivedAt === null &&
						tableNav.selectedItem.status !== 'COMPLETED_TODAY' &&
						!pendingRoutineIds.has(tableNav.selectedItem.id)
					)
			},
			'workspace.edit': () => {
				if (tableNav.selectedItem) onEdit(tableNav.selectedItem);
			},
			'routines.postpone': {
				run: () => {
					if (tableNav.selectedItem) void triggerRowAction('postpone', tableNav.selectedItem);
				},
				when: () =>
					Boolean(
						tableNav.selectedItem &&
						tableNav.selectedItem.archivedAt === null &&
						tableNav.selectedItem.isDueOrOverdue
					)
			}
		},
		{ when: () => active && tableNav.selectedItem !== null }
	);

	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (search.length > 0) {
				search = '';
			} else {
				searchInputEl?.blur();
			}
		}
	}
	function buildRowMenuEntries(r: RoutineView, includePrimary: boolean): ActionMenuInput[] {
		const isArchived = r.archivedAt !== null;
		if (isArchived) {
			return [
				...(includePrimary
					? [
							{
								label: m.common_open_details(),
								icon: ExternalLink,
								shortcut: 'list.open' as const,
								onSelect: () => void goto(`/routines/${r.id}`)
							},
							{ type: 'separator' as const }
						]
					: []),
				{
					label: m.common_restore(),
					icon: ArchiveRestore,
					onSelect: () => void toggleArchive(r, false)
				},
				{
					label: m.common_edit(),
					icon: Pencil,
					shortcut: 'workspace.edit',
					onSelect: () => onEdit(r)
				},
				{ type: 'separator' },
				{
					label: m.common_delete(),
					icon: Trash2,
					variant: 'destructive',
					onSelect: () => onDelete(r)
				}
			];
		}

		return [
			...(includePrimary
				? [
						{
							label: m.routines_quick_complete(),
							icon: Check,
							iconClass: 'text-emerald-600',
							shortcut: 'routines.complete' as const,
							onSelect: () => triggerRowAction('complete', r)
						},
						{
							label: m.routines_timer(),
							icon: Timer,
							shortcut: 'workspace.timer' as const,
							onSelect: () => onOpenTimer(r)
						},
						{
							label: m.common_open_details(),
							icon: ExternalLink,
							shortcut: 'list.open' as const,
							onSelect: () => void goto(`/routines/${r.id}`)
						},
						{ type: 'separator' as const }
					]
				: []),
			!r.isDueOrOverdue &&
				r.status !== 'COMPLETED_TODAY' && {
					label: m.routines_pull_today(),
					icon: CalendarPlus,
					onSelect: () => triggerRowAction('pullToToday', r)
				},
			r.isDueOrOverdue && {
				label: m.routines_postpone_tomorrow(),
				icon: CalendarArrowUp,
				shortcut: 'routines.postpone',
				onSelect: () => triggerRowAction('postpone', r)
			},
			r.isDueOrOverdue && {
				label: m.todos_postpone_date(),
				icon: CalendarDays,
				onSelect: () => {
					postponeTarget = r;
					postponeDialogDate = '';
				}
			},
			r.isDueOrOverdue && {
				label: m.routines_skip_occurrence(),
				icon: FastForward,
				onSelect: () => triggerRowAction('skip', r)
			},
			r.lastCompletedDate && {
				label: m.routines_undo_last(),
				icon: Undo2,
				onSelect: () => triggerRowAction('undo', r)
			},
			{ type: 'separator' },
			{
				label: m.common_edit(),
				icon: Pencil,
				shortcut: 'workspace.edit',
				onSelect: () => onEdit(r)
			},
			{
				label: m.common_archive(),
				icon: Archive,
				onSelect: () => void toggleArchive(r, true)
			},
			{
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive',
				onSelect: () => onDelete(r)
			}
		];
	}
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center gap-2.5">
		<div class="relative w-full max-w-xs">
			<Search
				class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				bind:ref={searchInputEl}
				bind:value={search}
				placeholder={m.common_search()}
				class="pr-8 pl-8"
				onfocus={() => (searchFocused = true)}
				onblur={() => (searchFocused = false)}
				oninput={handleSearchInput}
				onkeydown={handleSearchKeydown}
			/>
			{#if !searchFocused && search.length === 0}
				<ShortcutHint
					id="page.focusSearch"
					variant="kbd"
					class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
				/>
			{/if}
		</div>

		<Combobox
			bind:value={selectedGroupId}
			options={groupOptions}
			placeholder={m.common_all_groups()}
			searchPlaceholder={m.filter_search_groups()}
			class="min-w-44"
			ariaLabel={m.filter_by_group()}
		/>

		<Select.Root type="single" bind:value={selectedFocus}>
			<Select.Trigger class="min-w-40">
				<span data-slot="select-value">{selectedFocusLabel}</span>
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					<Select.Item value="all" label={m.common_all_focus_levels()} />
					{#each FOCUS_LEVELS as lvl (lvl)}
						<Select.Item value={lvl} label={FOCUS_LEVEL_META[lvl].label}>
							<span class="flex items-center gap-2">
								<span class="size-2 rounded-full {FOCUS_LEVEL_META[lvl].dotClass}"></span>
								{FOCUS_LEVEL_META[lvl].label}
							</span>
						</Select.Item>
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>

		{#if tags.length > 0}
			<Combobox
				bind:value={selectedTagId}
				options={tagOptions}
				placeholder={m.common_all_tags()}
				searchPlaceholder={m.filter_search_tags()}
				class="min-w-40"
				ariaLabel={m.filter_by_tag()}
			/>
		{/if}

		{#if archivedRoutines.length > 0}
			<div class="ml-auto flex items-center gap-2">
				<Switch id="routines-show-archived" bind:checked={showArchived} />
				<Label for="routines-show-archived" class="cursor-pointer text-xs text-muted-foreground">
					{m.common_show_archived()} ({archivedRoutines.length})
				</Label>
			</div>
		{/if}
	</div>

	{#if filtered.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed py-12 text-center"
		>
			{#if hasActiveFilters}
				<Search class="size-6 text-muted-foreground/70" />
				<p class="text-sm font-medium">{m.tomorrow_empty_filtered_title()}</p>
				<p class="text-xs text-muted-foreground">{m.tomorrow_empty_filtered_desc()}</p>
				<Button variant="outline" size="xs" onclick={clearFilters}>
					{m.tomorrow_clear_filters()}
				</Button>
			{:else if routines.length === 0 && archivedRoutines.length > 0 && !showArchived}
				<Archive class="size-6 text-muted-foreground/70" />
				<p class="text-sm font-medium">{m.routines_empty_all()}</p>
				<p class="text-xs text-muted-foreground">{m.common_all_archived_desc()}</p>
				<Button variant="outline" size="xs" onclick={() => (showArchived = true)}>
					{m.common_show_archived()}
				</Button>
			{:else}
				<p class="text-sm text-muted-foreground">{m.routines_empty_all()}</p>
			{/if}
		</div>
	{:else}
		<div class="divide-y divide-border/50 border-t">
			{#each filtered as r (r.id)}
				{@const focus = getFocusMeta(r.focusLevel)}
				{@const isArchived = r.archivedAt !== null}
				<ContextMenu.Root>
					<ContextMenu.Trigger>
						{#snippet child({ props })}
							<div
								{...props}
								data-shortcut-row={r.id}
								data-selected={tableNav.isSelected(r.id) ? 'true' : undefined}
								onclick={() => tableNav.select(r.id)}
								class="group -mx-2 flex items-center justify-between gap-3 px-2 py-3 transition-colors hover:bg-muted/20 {isArchived
									? 'opacity-70'
									: ''} {SHORTCUT_ROW_CLASS}"
							>
								<div class="flex min-w-0 flex-1 items-start gap-2.5">
									{#if isArchived}
										<Button
											type="button"
											variant="outline"
											size="icon-sm"
											disabled={pendingRoutineIds.has(r.id)}
											onclick={() => void toggleArchive(r, false)}
											class="mt-0.5 rounded-full text-muted-foreground hover:text-foreground"
											title={m.common_restore()}
											aria-label={m.common_restore()}
										>
											<ArchiveRestore class="size-3.5" />
										</Button>
									{:else}
										<Button
											type="button"
											variant="outline"
											size="icon-sm"
											disabled={pendingRoutineIds.has(r.id)}
											onclick={() => void triggerRowAction('complete', r)}
											class="mt-0.5 rounded-full border-emerald-500/40 text-emerald-600 hover:bg-emerald-500 hover:text-white dark:text-emerald-400"
											title={m.routines_quick_complete()}
											aria-label={m.routines_quick_complete()}
										>
											<Check class="size-3.5" />
										</Button>
									{/if}

									<div class="min-w-0 flex-1 space-y-1">
										<div class="flex flex-wrap items-center gap-1.5">
											<span
												class="size-2 shrink-0 rounded-full {focus.dotClass}"
												title={focus.label}
											></span>
											<a
												href="/routines/{r.id}"
												class="truncate text-sm font-medium hover:underline"
											>
												{r.name}
											</a>
											{#if r.groups.length > 0}
												{#each r.groups as g (g.id)}
													<Badge variant="secondary" class="h-5 px-1.5 text-xs font-normal">
														{g.name}
													</Badge>
												{/each}
											{:else}
												<Badge
													variant="outline"
													class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
												>
													{m.routines_standalone_badge()}
												</Badge>
											{/if}
											{#if isArchived}
												<Badge variant="secondary" class="h-5 px-1.5 text-xs font-normal">
													{m.routines_archived_badge()}
												</Badge>
											{:else if r.status === 'OVERDUE'}
												<Badge
													variant="outline"
													class="h-5 border-amber-400/50 bg-amber-500/10 px-1.5 text-xs text-amber-700 dark:text-amber-300"
												>
													{m.routines_status_overdue({ days: String(r.daysOverdue) })}
												</Badge>
											{:else if r.status === 'DUE_TODAY'}
												<Badge
													variant="outline"
													class="h-5 border-emerald-500/40 bg-emerald-500/10 px-1.5 text-xs text-emerald-700 dark:text-emerald-300"
												>
													{r.isPulledEarly
														? m.routines_pulled_early()
														: m.routines_status_due_today()}
												</Badge>
											{:else if r.status === 'COMPLETED_TODAY'}
												<Badge
													variant="secondary"
													class="h-5 px-1.5 text-xs text-emerald-600 dark:text-emerald-400"
												>
													{m.routines_status_completed_today()}
												</Badge>
											{:else if r.status === 'POSTPONED'}
												<Badge
													variant="outline"
													class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
												>
													{m.routines_postponed()} ({r.nextDueDate.slice(5)})
												</Badge>
											{:else}
												<Badge
													variant="outline"
													class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
												>
													{m.routines_status_upcoming({ days: String(r.daysUntilDue) })}
												</Badge>
											{/if}
										</div>

										<div class="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
											<span>{formatRecurrenceLabel(r)}</span>
											{#if r.preferredTime}
												<span class="font-mono tabular-nums">{r.preferredTime}</span>
											{/if}
											<span class="font-mono tabular-nums">~{r.estimatedMinutes}m</span>
											{#each r.tags as tag (tag.id)}
												<span class="inline-flex items-center gap-0.5">
													<Hash class="size-2.5 opacity-70" />{tag.name}
												</span>
											{/each}
										</div>
									</div>
								</div>

								<div class="flex shrink-0 items-center gap-0.5">
									{#if isArchived}
										<Button
											variant="outline"
											size="xs"
											disabled={pendingRoutineIds.has(r.id)}
											onclick={() => void toggleArchive(r, false)}
										>
											<ArchiveRestore class="size-3.5" />
											{m.common_restore()}
										</Button>
									{:else}
										<Button
											variant="ghost"
											size="icon"
											class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
											onclick={() => onOpenTimer(r)}
											title={m.routines_timer()}
											aria-label={m.routines_timer()}
										>
											<Timer class="size-4" />
										</Button>
									{/if}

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
											<ActionMenuItems variant="dropdown" entries={buildRowMenuEntries(r, false)} />
										</DropdownMenu.Content>
									</DropdownMenu.Root>
								</div>
							</div>
						{/snippet}
					</ContextMenu.Trigger>
					<ContextMenu.Content>
						<ActionMenuItems variant="context" entries={buildRowMenuEntries(r, true)} />
					</ContextMenu.Content>
				</ContextMenu.Root>
			{/each}
		</div>
	{/if}
</div>

<DatePromptDialog
	open={postponeTarget !== null}
	title={m.routines_postpone_dialog_title({ name: postponeTarget?.name ?? '' })}
	description={m.routines_postpone_dialog_desc()}
	label={m.routines_next_due_date_label()}
	bind:value={postponeDialogDate}
	onSubmit={() => {
		if (postponeTarget && postponeDialogDate) {
			triggerRowAction('postpone', postponeTarget, postponeDialogDate);
		}
	}}
	onClose={() => (postponeTarget = null)}
/>
