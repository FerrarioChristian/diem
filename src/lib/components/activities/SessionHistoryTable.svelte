<script lang="ts">
	import CheckSquare from '@lucide/svelte/icons/check-square';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { formatClock, formatDuration } from '#lib/utils/duration.js';
	import { formatLocalizedDateTime, getIntlLocale } from '#lib/utils/i18n.js';
	import type { ActivitySessionRow } from '#lib/server/services/activity.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		activityId?: string;
		sessions: ActivitySessionRow[];
		totalCount?: number;
		hasMore?: boolean;
		loadingMore?: boolean;
		nowMs: number;
		onLoadMore?: () => void;
		onEdit: (session: ActivitySessionRow) => void;
		onDelete: (session: ActivitySessionRow) => void;
	}

	let {
		activityId,
		sessions,
		totalCount,
		hasMore = false,
		loadingMore = false,
		nowMs,
		onLoadMore,
		onEdit,
		onDelete
	}: Props = $props();

	let remainingCount = $derived(Math.max(0, (totalCount ?? sessions.length) - sessions.length));

	function formatTimeOnly(iso: string): string {
		return new Intl.DateTimeFormat(getIntlLocale(), {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(new Date(iso));
	}

	function isSameLocalDay(aIso: string, bIso: string): boolean {
		const a = new Date(aIso);
		const b = new Date(bIso);
		return (
			a.getFullYear() === b.getFullYear() &&
			a.getMonth() === b.getMonth() &&
			a.getDate() === b.getDate()
		);
	}

	function formatSessionSpan(startAt: string, endAt: string | null): string {
		const startLabel = formatLocalizedDateTime(startAt);
		if (!endAt) return startLabel;
		if (isSameLocalDay(startAt, endAt)) {
			return `${startLabel} – ${formatTimeOnly(endAt)}`;
		}
		return `${startLabel} – ${formatLocalizedDateTime(endAt)}`;
	}

	function buildMenuEntries(session: ActivitySessionRow): ActionMenuInput[] {
		return [
			{
				label: m.common_edit(),
				icon: Pencil,
				onSelect: () => onEdit(session)
			},
			{ type: 'separator' },
			{
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive',
				onSelect: () => onDelete(session)
			}
		];
	}
</script>

{#if sessions.length === 0}
	<div class="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
		{m.activity_details_no_sessions()}
	</div>
{:else}
	<div>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.activity_details_col_session()}</Table.Head>
					<Table.Head class="text-right">{m.activity_details_duration()}</Table.Head>
					<Table.Head class="w-12 text-right">
						<span class="sr-only">{m.common_actions()}</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each sessions as session (session.id)}
					{@const isLive = session.endAt === null}
					{@const liveSec = isLive
						? Math.max(0, Math.floor((nowMs - new Date(session.startAt).getTime()) / 1000))
						: session.durationSeconds}
					{#snippet sessionCells()}
						<Table.Cell class="py-3">
							<div class="flex flex-col gap-0.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-sm tabular-nums">
										{formatSessionSpan(session.startAt, session.endAt)}
									</span>
									{#if isLive}
										<Badge
											variant="outline"
											class="h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-xs text-emerald-700 dark:text-emerald-300"
										>
											<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
											{m.activity_details_running()}
										</Badge>
									{/if}
								</div>

								{#if session.todoTitle || session.notes}
									<div
										class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground"
									>
										{#if session.todoTitle}
											{#if activityId && session.todoId}
												<a
													href="/activities/{activityId}/todos/{session.todoId}"
													class="inline-flex max-w-60 items-center gap-1 font-medium text-foreground/80 hover:text-foreground hover:underline"
												>
													<CheckSquare class="size-3 shrink-0 opacity-75" />
													<span class="truncate">{session.todoTitle}</span>
												</a>
											{:else}
												<span
													class="inline-flex max-w-60 items-center gap-1 font-medium text-foreground/80"
												>
													<CheckSquare class="size-3 shrink-0 opacity-75" />
													<span class="truncate">{session.todoTitle}</span>
												</span>
											{/if}
										{/if}
										{#if session.notes}
											<span class="line-clamp-1 max-w-lg">{session.notes}</span>
										{/if}
									</div>
								{/if}
							</div>
						</Table.Cell>

						<Table.Cell class="py-3 text-right text-sm font-medium tabular-nums">
							{isLive ? formatClock(liveSec) : formatDuration(session.durationSeconds)}
						</Table.Cell>

						<Table.Cell class="py-3 text-right">
							{#if !isLive}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="ghost"
												size="icon-sm"
												class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100 lg:data-[state=open]:opacity-100"
												aria-label={m.common_actions()}
											>
												<MoreHorizontal class="size-4" />
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end">
										<ActionMenuItems variant="dropdown" entries={buildMenuEntries(session)} />
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{/if}
						</Table.Cell>
					{/snippet}

					{#if isLive}
						<Table.Row class="group">
							{@render sessionCells()}
						</Table.Row>
					{:else}
						<ContextMenu.Root>
							<ContextMenu.Trigger>
								{#snippet child({ props })}
									<Table.Row {...props} class="group">
										{@render sessionCells()}
									</Table.Row>
								{/snippet}
							</ContextMenu.Trigger>
							<ContextMenu.Content>
								<ActionMenuItems variant="context" entries={buildMenuEntries(session)} />
							</ContextMenu.Content>
						</ContextMenu.Root>
					{/if}
				{/each}
			</Table.Body>
		</Table.Root>

		{#if hasMore && onLoadMore}
			<div class="flex justify-center py-3">
				<Button variant="ghost" size="sm" disabled={loadingMore} onclick={onLoadMore}>
					{loadingMore
						? m.common_loading()
						: m.activity_details_load_more({ count: String(remainingCount) })}
				</Button>
			</div>
		{/if}
	</div>
{/if}
