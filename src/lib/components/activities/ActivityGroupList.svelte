<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Timer from '@lucide/svelte/icons/timer';
	import Star from '@lucide/svelte/icons/star';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ListTodo from '@lucide/svelte/icons/list-todo';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { getCategoryColor } from '#lib/utils/colors.js';
	import { getFocusMeta } from '#lib/utils/focus.js';
	import { formatClock, formatDuration } from '#lib/utils/duration.js';
	import { pomodoro } from '#lib/stores/pomodoro.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { ActivitySummaryItem } from '#lib/server/services/activity.service.js';
	import * as m from '#lib/paraglide/messages.js';

	export interface ActivityCategoryGroup {
		key: string;
		name: string;
		color: string;
		weekSeconds: number;
		items: ActivitySummaryItem[];
	}

	interface Props {
		groups: ActivityCategoryGroup[];
		nowMs: number;
		selectedId?: string | null;
		onSelect?: (id: string) => void;
		onEdit: (activity: ActivitySummaryItem) => void;
		onDelete: (activity: ActivitySummaryItem) => void;
	}

	let { groups, nowMs, selectedId = null, onSelect, onEdit, onDelete }: Props = $props();

	let collapsedKeys = $state<Record<string, boolean>>({});
	let archiveForm: HTMLFormElement | undefined = $state();
	let archiveTargetId = $state('');
	let archiveAction = $state<'archive' | 'restore'>('archive');

	function toggleGroup(key: string) {
		collapsedKeys = { ...collapsedKeys, [key]: !collapsedKeys[key] };
	}

	function triggerArchive(activity: ActivitySummaryItem) {
		archiveTargetId = activity.id;
		archiveAction = activity.archivedAt ? 'restore' : 'archive';
		queueMicrotask(() => archiveForm?.requestSubmit());
	}

	async function toggleFavorite(activity: ActivitySummaryItem) {
		const res = await fetch(`/api/activities/${activity.id}/favorite`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{}'
		});
		if (res.ok) {
			const data = await res.json().catch(() => ({}));
			toast(
				data.isFavorite
					? m.activities_pinned_toast({ name: activity.name })
					: m.activities_unpinned_toast({ name: activity.name })
			);
			await invalidateAll();
		} else {
			toast.error(m.activities_favorite_error());
		}
	}

	function liveElapsed(startIso: string | null): number {
		if (!startIso) return 0;
		return Math.max(0, Math.floor((nowMs - new Date(startIso).getTime()) / 1000));
	}
</script>

<form
	bind:this={archiveForm}
	method="POST"
	action={`?/${archiveAction}`}
	class="hidden"
	use:enhance={() => {
		const isRestoring = archiveAction === 'restore';
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toast.success(isRestoring ? m.activities_restored_toast() : m.activities_archived_toast());
			}
			await update();
		};
	}}
>
	<input type="hidden" name="id" value={archiveTargetId} />
</form>

<div class="space-y-8">
	{#each groups as group (group.key)}
		{@const color = getCategoryColor(group.color)}
		{@const isOpen = !collapsedKeys[group.key]}
		<section class="space-y-2">
			<Collapsible.Root open={isOpen} onOpenChange={() => toggleGroup(group.key)}>
				<Collapsible.Trigger
					class="flex w-full items-center justify-between gap-3 py-1 text-left transition-opacity hover:opacity-80"
				>
					<div class="flex min-w-0 items-center gap-2">
						<ChevronDown
							class="size-3.5 shrink-0 text-muted-foreground transition-transform {isOpen
								? ''
								: '-rotate-90'}"
						/>
						<span class="size-2 shrink-0 rounded-full {color.dotClass}"></span>
						<h2 class="truncate text-sm font-semibold tracking-tight">{group.name}</h2>
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{group.items.length}
						</span>
					</div>

					<span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
						{m.activities_group_week_total({ duration: formatDuration(group.weekSeconds) })}
					</span>
				</Collapsible.Trigger>

				<Collapsible.Content>
					<div class="divide-y divide-border/50 border-t">
						{#each group.items as activity (activity.id)}
							{@const focus = getFocusMeta(activity.focusLevel)}
							{@const isRunning = activity.activeSessionStartAt !== null}
							<ContextMenu.Root>
								<ContextMenu.Trigger>
									{#snippet child({ props })}
										<div
											{...props}
											data-shortcut-row={activity.id}
											data-selected={selectedId === activity.id ? 'true' : undefined}
											onclick={() => onSelect?.(activity.id)}
											class="group -mx-2 flex items-center justify-between gap-3 px-2 py-2.5 transition-colors hover:bg-muted/20 {activity.archivedAt
												? 'opacity-60'
												: ''} {SHORTCUT_ROW_CLASS}"
										>
											<div class="flex min-w-0 flex-1 items-start gap-2.5">
												{#if !activity.archivedAt}
													{#if isRunning}
														<Button
															type="button"
															variant="destructive"
															size="icon"
															disabled={timerFlow.busy}
															onclick={() =>
																timerFlow.requestStopByActivityId(activity.id, activity.name)}
															class="mt-0.5 shrink-0"
															title={m.activities_stop()}
															aria-label={m.activities_stop()}
														>
															<Square class="size-3 fill-current" />
														</Button>
													{:else}
														<Button
															type="button"
															variant="default"
															size="icon"
															disabled={timerFlow.busy}
															onclick={() =>
																timerFlow.requestStart({
																	activityId: activity.id,
																	activityName: activity.name,
																	focusLevel: activity.focusLevel,
																	openTodos: activity.openTodos
																})}
															class="mt-0.5 shrink-0"
															title={m.activities_start()}
															aria-label={m.activities_start()}
														>
															<Play class="size-3.5 fill-current" />
														</Button>
													{/if}
												{:else}
													<span
														class="mt-0.5 flex size-8 shrink-0 items-center justify-center text-muted-foreground/50"
														aria-hidden="true"
													>
														<Archive class="size-3.5" />
													</span>
												{/if}

												<div class="min-w-0 flex-1 space-y-0.5">
													<div class="flex flex-wrap items-center gap-1.5">
														<span
															class="size-2 shrink-0 rounded-full {focus.dotClass}"
															title={focus.label}
														></span>
														<a
															href="/activities/{activity.id}"
															class="truncate text-sm font-medium hover:underline"
														>
															{activity.name}
														</a>
														{#if activity.isFavorite}
															<Star
																class="size-3.5 shrink-0 fill-amber-400 text-amber-400"
																aria-label={m.activities_favorite_aria()}
															/>
														{/if}
														{#if isRunning}
															<span
																class="inline-flex h-5 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 font-mono text-xs font-medium text-emerald-700 tabular-nums dark:text-emerald-300"
															>
																<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"
																></span>
																{formatClock(liveElapsed(activity.activeSessionStartAt))}
																{#if activity.activeTodoTitle}
																	<span class="max-w-36 truncate font-sans font-normal opacity-80">
																		· {activity.activeTodoTitle}
																	</span>
																{/if}
															</span>
														{/if}
														{#if activity.openTodoCount > 0}
															<a href="/activities/{activity.id}#todos">
																<Badge
																	variant="secondary"
																	class="h-5 gap-1 px-1.5 font-mono text-xs font-normal tabular-nums hover:bg-secondary/80"
																>
																	<ListTodo class="size-3" />
																	{activity.openTodoCount}
																</Badge>
															</a>
														{/if}
													</div>

													<div
														class="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground"
													>
														<span>{focus.label}</span>
														{#if activity.description}
															<span class="max-w-md truncate">{activity.description}</span>
														{/if}
														{#each activity.tags as tag (tag.id)}
															<span class="inline-flex items-center gap-0.5">
																<Hash class="size-2.5 opacity-70" />{tag.name}
															</span>
														{/each}
													</div>
												</div>
											</div>

											<div class="flex shrink-0 items-center gap-2 sm:gap-3">
												<div class="text-right font-mono tabular-nums">
													<p class="text-sm font-medium">{formatDuration(activity.weekSeconds)}</p>
													<p class="hidden text-[11px] text-muted-foreground sm:block">
														{formatDuration(activity.totalSeconds)}
													</p>
												</div>

												<div class="flex items-center gap-0.5">
													{#if !activity.archivedAt}
														<Button
															variant="ghost"
															size="icon"
															class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
															onclick={() =>
																pomodoro.openForActivity(activity.id, activity.name, {
																	focusLevel: activity.focusLevel,
																	openTodos: activity.openTodos
																})}
															title={m.activities_pomodoro()}
															aria-label={m.activities_pomodoro()}
														>
															<Timer class="size-4 text-amber-500" />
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
															<DropdownMenu.Item onclick={() => toggleFavorite(activity)}>
																<Star
																	class="size-4 {activity.isFavorite
																		? 'fill-amber-400 text-amber-400'
																		: ''}"
																/>
																{activity.isFavorite
																	? m.today_unpin_quick_start()
																	: m.today_pin_quick_start()}
																<DropdownMenu.Shortcut>
																	<ShortcutHint id="activities.favorite" variant="menu" />
																</DropdownMenu.Shortcut>
															</DropdownMenu.Item>
															<DropdownMenu.Item onclick={() => onEdit(activity)}>
																<Pencil class="size-4" />
																{m.common_edit()}
																<DropdownMenu.Shortcut>
																	<ShortcutHint id="workspace.edit" variant="menu" />
																</DropdownMenu.Shortcut>
															</DropdownMenu.Item>
															<DropdownMenu.Item onclick={() => triggerArchive(activity)}>
																{#if activity.archivedAt}
																	<ArchiveRestore class="size-4" />
																	{m.common_restore()}
																{:else}
																	<Archive class="size-4" />
																	{m.common_archive()}
																{/if}
															</DropdownMenu.Item>
															<DropdownMenu.Separator />
															<DropdownMenu.Item
																variant="destructive"
																onclick={() => onDelete(activity)}
															>
																<Trash2 class="size-4" />
																{m.common_delete()}
															</DropdownMenu.Item>
														</DropdownMenu.Content>
													</DropdownMenu.Root>
												</div>
											</div>
										</div>
									{/snippet}
								</ContextMenu.Trigger>
								<ContextMenu.Content>
									{#if !activity.archivedAt}
										{#if isRunning}
											<ContextMenu.Item
												onclick={() =>
													timerFlow.requestStopByActivityId(activity.id, activity.name)}
											>
												<Square class="size-4 fill-current text-destructive" />
												{m.activities_stop()}
												<ContextMenu.Shortcut>
													<ShortcutHint id="workspace.timer" variant="menu" />
												</ContextMenu.Shortcut>
											</ContextMenu.Item>
										{:else}
											<ContextMenu.Item
												onclick={() =>
													timerFlow.requestStart({
														activityId: activity.id,
														activityName: activity.name,
														focusLevel: activity.focusLevel,
														openTodos: activity.openTodos
													})}
											>
												<Play class="size-4" />
												{m.activities_start()}
												<ContextMenu.Shortcut>
													<ShortcutHint id="workspace.timer" variant="menu" />
												</ContextMenu.Shortcut>
											</ContextMenu.Item>
										{/if}
										<ContextMenu.Item
											onclick={() =>
												pomodoro.openForActivity(activity.id, activity.name, {
													focusLevel: activity.focusLevel,
													openTodos: activity.openTodos
												})}
										>
											<Timer class="size-4 text-amber-500" />
											{m.activities_pomodoro()}
											<ContextMenu.Shortcut>
												<ShortcutHint id="workspace.countdown" variant="menu" />
											</ContextMenu.Shortcut>
										</ContextMenu.Item>
									{/if}
									<ContextMenu.Item onclick={() => goto(`/activities/${activity.id}`)}>
										<ExternalLink class="size-4" />
										{m.common_open_details()}
										<ContextMenu.Shortcut>
											<ShortcutHint id="list.open" variant="menu" />
										</ContextMenu.Shortcut>
									</ContextMenu.Item>
									<ContextMenu.Separator />
									<ContextMenu.Item onclick={() => toggleFavorite(activity)}>
										<Star
											class="size-4 {activity.isFavorite ? 'fill-amber-400 text-amber-400' : ''}"
										/>
										{activity.isFavorite ? m.today_unpin_quick_start() : m.today_pin_quick_start()}
										<ContextMenu.Shortcut>
											<ShortcutHint id="activities.favorite" variant="menu" />
										</ContextMenu.Shortcut>
									</ContextMenu.Item>
									<ContextMenu.Item onclick={() => onEdit(activity)}>
										<Pencil class="size-4" />
										{m.common_edit()}
										<ContextMenu.Shortcut>
											<ShortcutHint id="workspace.edit" variant="menu" />
										</ContextMenu.Shortcut>
									</ContextMenu.Item>
									<ContextMenu.Item onclick={() => triggerArchive(activity)}>
										{#if activity.archivedAt}
											<ArchiveRestore class="size-4" />
											{m.common_restore()}
										{:else}
											<Archive class="size-4" />
											{m.common_archive()}
										{/if}
									</ContextMenu.Item>
									<ContextMenu.Separator />
									<ContextMenu.Item variant="destructive" onclick={() => onDelete(activity)}>
										<Trash2 class="size-4" />
										{m.common_delete()}
									</ContextMenu.Item>
								</ContextMenu.Content>
							</ContextMenu.Root>
						{/each}
					</div>
				</Collapsible.Content>
			</Collapsible.Root>
		</section>
	{/each}
</div>
