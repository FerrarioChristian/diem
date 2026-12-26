<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { formatClock, formatDuration } from '#lib/utils/duration.js';
	import { formatLocalizedDateTime } from '#lib/utils/i18n.js';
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
</script>

{#if sessions.length === 0}
	<div class="py-12 text-center text-sm text-muted-foreground">
		{m.activity_details_no_sessions()}
	</div>
{:else}
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>{m.activity_details_start_time()}</Table.Head>
				<Table.Head>{m.activity_details_end_time()}</Table.Head>
				<Table.Head>{m.activity_details_duration()}</Table.Head>
				<Table.Head class="hidden md:table-cell">
					{m.activity_details_col_todo_notes({ notes: m.common_notes() })}
				</Table.Head>
				<Table.Head class="w-24 text-right">{m.common_actions()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each sessions as session (session.id)}
				{@const isLive = session.endAt === null}
				{@const liveSec = isLive
					? Math.max(0, Math.floor((nowMs - new Date(session.startAt).getTime()) / 1000))
					: session.durationSeconds}
				<Table.Row class="group">
					<Table.Cell class="font-mono tabular-nums">
						{formatLocalizedDateTime(session.startAt)}
					</Table.Cell>
					<Table.Cell class="font-mono tabular-nums">
						{#if session.endAt}
							{formatLocalizedDateTime(session.endAt)}
						{:else}
							<Badge
								variant="outline"
								class="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
							>
								{m.activity_details_running()}
							</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="font-mono font-medium tabular-nums">
						{isLive ? formatClock(liveSec) : formatDuration(session.durationSeconds)}
					</Table.Cell>
					<Table.Cell class="hidden max-w-80 md:table-cell">
						<div class="flex flex-wrap items-center gap-1.5">
							{#if session.todoTitle}
								{#if activityId && session.todoId}
									<a href="/activities/{activityId}/todos/{session.todoId}" class="max-w-44">
										<Badge
											variant="secondary"
											class="max-w-full justify-start font-normal hover:bg-secondary/80"
										>
											<span class="truncate">{session.todoTitle}</span>
										</Badge>
									</a>
								{:else}
									<Badge variant="secondary" class="max-w-44 justify-start font-normal">
										<span class="truncate">{session.todoTitle}</span>
									</Badge>
								{/if}
							{/if}
							{#if session.notes}
								<span class="truncate text-muted-foreground">{session.notes}</span>
							{:else if !session.todoTitle}
								<span class="text-muted-foreground">—</span>
							{/if}
						</div>
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if !isLive}
							<div
								class="flex items-center justify-end gap-1 transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
							>
								<Button
									variant="ghost"
									size="icon-sm"
									onclick={() => onEdit(session)}
									aria-label={m.common_edit()}
								>
									<Pencil class="size-3.5" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									class="text-muted-foreground hover:text-destructive"
									onclick={() => onDelete(session)}
									aria-label={m.common_delete()}
								>
									<Trash2 class="size-3.5" />
								</Button>
							</div>
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>

	{#if hasMore && onLoadMore}
		<div class="flex justify-center border-t border-border/60 py-3">
			<Button variant="ghost" size="sm" disabled={loadingMore} onclick={onLoadMore}>
				{loadingMore
					? m.common_loading()
					: m.activity_details_load_more({ count: String(remainingCount) })}
			</Button>
		</div>
	{/if}
{/if}
