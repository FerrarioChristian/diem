<script lang="ts">
	import { enhance } from '$app/forms';
	import Play from '@lucide/svelte/icons/play';
	import Clock from '@lucide/svelte/icons/clock';
	import Pencil from '@lucide/svelte/icons/pencil';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import RoutineRow from './RoutineRow.svelte';
	import { getCategoryColor } from '#lib/utils/colors.js';
	import { getFocusMeta } from '#lib/utils/focus.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import type { RoutineSessionSummary, RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		summary: RoutineSessionSummary;
		actionPrefix?: string;
		selectedId?: string | null;
		onSelect?: (id: string) => void;
		onStartSession: (summary: RoutineSessionSummary) => void;
		onOpenTimer: (routine: RoutineView) => void;
		onEdit: (routine: RoutineView) => void;
		onDelete?: (routine: RoutineView) => void;
		onEditGroup?: (groupId: string) => void;
	}

	let {
		summary,
		actionPrefix = '',
		selectedId = null,
		onSelect,
		onStartSession,
		onOpenTimer,
		onEdit,
		onDelete,
		onEditGroup
	}: Props = $props();

	let groupOpen = $state(true);
	let upcomingOpen = $state(false);
	let color = $derived(getCategoryColor(summary.categoryColor));
</script>

<section class="space-y-2">
	<Collapsible.Root bind:open={groupOpen}>
		<div class="group/grp flex flex-wrap items-center justify-between gap-2 py-1">
			<Collapsible.Trigger
				class="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left transition-opacity hover:opacity-80"
			>
				<ChevronDown
					class="size-3.5 shrink-0 text-muted-foreground transition-transform {groupOpen
						? ''
						: '-rotate-90'}"
				/>
				<h2 class="truncate text-sm font-semibold tracking-tight">{summary.sessionGroup}</h2>
				{#if summary.categoryName}
					<Badge
						variant="outline"
						class="h-5 gap-1.5 px-1.5 text-xs font-normal {color.badgeClass}"
					>
						<span class="size-1.5 rounded-full {color.dotClass}"></span>
						{summary.categoryName}
					</Badge>
				{/if}
				<span class="font-mono text-xs text-muted-foreground tabular-nums">
					{m.today_due_count({ count: String(summary.dueTasks) })}
				</span>
				{#if summary.preferredTime}
					<span class="font-mono text-xs text-muted-foreground tabular-nums">
						· {summary.preferredTime}
					</span>
				{/if}
				<span
					class="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums"
				>
					<Clock class="size-3" />
					~{summary.totalEstimatedMinutesDue}m
				</span>
			</Collapsible.Trigger>

			<div class="flex shrink-0 items-center gap-1.5">
				{#if onEditGroup}
					<Button
						variant="ghost"
						size="icon-sm"
						class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within/grp:opacity-100 lg:group-hover/grp:opacity-100"
						onclick={() => onEditGroup(summary.groupId)}
						aria-label={m.routines_group_edit()}
					>
						<Pencil class="size-3.5" />
					</Button>
				{/if}
				<Button
					size="sm"
					class="bg-emerald-600 text-white hover:bg-emerald-700"
					onclick={() => onStartSession(summary)}
				>
					<Play class="size-3.5 fill-current" />
					{m.routines_start_session()}
				</Button>
			</div>
		</div>

		<Collapsible.Content>
			<div class="divide-y divide-border/50 border-t">
				{#each summary.dueRoutines as routine (routine.id)}
					<RoutineRow
						{routine}
						{actionPrefix}
						selected={selectedId === routine.id}
						onSelect={() => onSelect?.(routine.id)}
						{onOpenTimer}
						{onEdit}
						{onDelete}
					/>
				{/each}
			</div>

			{#if summary.upcomingSoonRoutines.length > 0}
				<div class="border-t border-border/50 pt-2">
					<Collapsible.Root bind:open={upcomingOpen}>
						<Collapsible.Trigger
							class="flex w-full items-center justify-between py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
						>
							<span>
								{m.routines_upcoming_soon()} ({summary.upcomingSoonRoutines.length})
							</span>
							<ChevronDown
								class="size-3.5 transition-transform {upcomingOpen ? 'rotate-180' : ''}"
							/>
						</Collapsible.Trigger>

						<Collapsible.Content class="divide-y divide-border/40 pt-1">
							{#each summary.upcomingSoonRoutines as up (up.id)}
								{@const focus = getFocusMeta(up.focusLevel)}
								<div class="flex flex-wrap items-center justify-between gap-2 py-2">
									<div class="flex min-w-0 items-center gap-2">
										<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
										<a
											href="/routines/{up.id}"
											class="truncate text-sm font-medium hover:underline"
										>
											{up.name}
										</a>
										<Badge
											variant="outline"
											class="h-5 px-1.5 text-xs font-normal text-muted-foreground"
										>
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
										action="{actionPrefix}?/pullToToday"
										use:enhance={() => {
											const upId = up.id;
											const upName = up.name;
											return async ({ result, update }) => {
												if (result.type === 'success') {
													toastWithUndo(
														m.routines_pulled_session_toast({ name: upName }),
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
						</Collapsible.Content>
					</Collapsible.Root>
				</div>
			{/if}
		</Collapsible.Content>
	</Collapsible.Root>
</section>
