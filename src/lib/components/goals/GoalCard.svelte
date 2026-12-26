<script lang="ts">
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Globe from '@lucide/svelte/icons/globe';
	import Tag from '@lucide/svelte/icons/tag';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import type { GoalProgressView } from '#lib/server/services/goal.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		goal: GoalProgressView;
		selected?: boolean;
		onSelect?: () => void;
		onEdit: (goal: GoalProgressView) => void;
		onDelete: (goal: GoalProgressView) => void;
	}

	let { goal, selected = false, onSelect, onEdit, onDelete }: Props = $props();

	let color = $derived(getCategoryColor(goal.color));
	let barColorClass = $derived.by(() => {
		if (goal.isLimitExceeded) return 'bg-destructive';
		if (goal.isReached) return 'bg-emerald-500';
		if (goal.goalType === 'LIMIT') return 'bg-amber-500';
		return 'bg-primary';
	});
</script>

<Card.Root
	data-shortcut-row={goal.id}
	data-selected={selected ? 'true' : undefined}
	onclick={() => onSelect?.()}
	class="flex flex-col justify-between transition-colors {SHORTCUT_ROW_CLASS}"
>
	<Card.Header>
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0 flex-1 space-y-1.5">
				<div class="flex items-center gap-2">
					{#if goal.scope === 'global'}
						<Globe class="size-4 shrink-0 text-muted-foreground" />
					{:else if goal.scope === 'category'}
						<Tag class="size-4 shrink-0 text-muted-foreground" />
					{:else}
						<ListChecks class="size-4 shrink-0 text-muted-foreground" />
					{/if}
					<Card.Title class="truncate text-base">
						{goal.scope === 'global' ? m.goals_global_label() : goal.targetName}
					</Card.Title>
				</div>

				<div class="flex flex-wrap items-center gap-1.5">
					<Badge variant="outline" class="font-normal">
						{goal.period === 'WEEKLY' ? m.goals_period_weekly() : m.goals_period_monthly()}
					</Badge>
					<Badge
						variant="outline"
						class="font-normal {goal.goalType === 'LIMIT'
							? 'border-amber-300/70 text-amber-700 dark:border-amber-800 dark:text-amber-300'
							: color.badgeClass}"
					>
						{goal.goalType === 'LIMIT' ? m.goals_type_limit() : m.goals_type_target()}
					</Badge>
				</div>
			</div>

			<div class="flex items-center gap-1">
				<Button
					variant="ghost"
					size="icon-sm"
					class="text-muted-foreground"
					onclick={() => onEdit(goal)}
					aria-label={m.common_edit()}
				>
					<Pencil class="size-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					class="text-muted-foreground hover:text-destructive"
					onclick={() => onDelete(goal)}
					aria-label={m.common_delete()}
				>
					<Trash2 class="size-4" />
				</Button>
			</div>
		</div>
	</Card.Header>

	<Card.Content class="space-y-3">
		<div class="flex items-baseline justify-between gap-2">
			<span class="font-mono text-2xl font-semibold tabular-nums">
				{formatDuration(goal.currentSeconds)}
			</span>
			<span class="font-mono text-sm text-muted-foreground tabular-nums">
				/ {formatDuration(goal.targetSeconds)} ({Math.round(goal.progressPercent)}%)
			</span>
		</div>

		<div class="h-2 w-full overflow-hidden rounded-full bg-muted">
			<div
				class="h-full rounded-full transition-all duration-300 {barColorClass}"
				style="width: {goal.progressPercent}%"
			></div>
		</div>

		<div class="flex items-center gap-1.5 text-sm">
			{#if goal.isReached}
				<CheckCircle2 class="size-4 text-emerald-500" />
				<span class="font-medium text-emerald-600 dark:text-emerald-400">{m.goals_reached()}</span>
			{:else if goal.isLimitExceeded}
				<AlertTriangle class="size-4 text-destructive" />
				<span class="font-medium text-destructive">{m.goals_limit_exceeded()}</span>
			{:else if goal.goalType === 'LIMIT'}
				<span class="text-muted-foreground">{m.goals_within_limit()}</span>
			{:else}
				<span class="text-muted-foreground">
					{m.goals_remaining({
						duration: formatDuration(Math.max(0, goal.targetSeconds - goal.currentSeconds))
					})}
				</span>
			{/if}
		</div>
	</Card.Content>
</Card.Root>
