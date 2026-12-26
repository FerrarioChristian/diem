<script lang="ts">
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Flag from '@lucide/svelte/icons/flag';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import type { TomorrowUnfinishedTodayItem } from '#lib/server/services/tomorrow.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		items: TomorrowUnfinishedTodayItem[];
		todayStr?: string;
		onMoveToTomorrow: (item: TomorrowUnfinishedTodayItem) => void;
		onSkipTodayRoutine: (item: TomorrowUnfinishedTodayItem) => void;
	}

	let { items, todayStr = '', onMoveToTomorrow, onSkipTodayRoutine }: Props = $props();
</script>

{#if items.length > 0}
	<section class="space-y-2.5">
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-1.5">
				<AlertCircle class="size-3.5 text-amber-500" />
				<h2 class="text-sm font-semibold tracking-tight">
					{m.tomorrow_unfinished_heading({ count: String(items.length) })}
				</h2>
			</div>
			<Button href="/" variant="ghost" size="xs">{m.common_today()}</Button>
		</div>
		<p class="text-xs text-muted-foreground">
			{m.tomorrow_unfinished_desc()}
		</p>

		<div class="max-h-64 overflow-y-auto border-t">
			{#each items as item (item.id)}
				{@const focus = getFocusMeta(item.focusLevel)}
				{@const isDueOverdue = Boolean(item.dueDate && todayStr && item.dueDate < todayStr)}
				<div class="flex items-center justify-between gap-2 py-2">
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
							{#if item.priority === 'HIGH'}
								<Flag class="size-3 shrink-0 text-amber-500" aria-label={m.todos_priority_high()} />
							{/if}
							<span class="truncate text-sm font-medium">{item.title}</span>
						</div>
						<div
							class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
						>
							<span>
								{item.kind === 'ROUTINE' ? m.active_sessions_routine_badge() : item.subtitle}
							</span>
							{#if item.dueDate}
								<span aria-hidden="true">·</span>
								<span class="tabular-nums {isDueOverdue ? 'font-medium text-destructive' : ''}">
									{m.todos_due_short({ date: item.dueDate })}
								</span>
							{/if}
							{#if item.estimatedMinutes}
								<span aria-hidden="true">·</span>
								<span class="tabular-nums">~{item.estimatedMinutes}m</span>
							{/if}
						</div>
					</div>

					<div class="flex shrink-0 items-center gap-1">
						{#if item.kind === 'ROUTINE'}
							<Button
								variant="ghost"
								size="icon"
								class="text-muted-foreground"
								onclick={() => onSkipTodayRoutine(item)}
								title={m.tomorrow_skip_today_title()}
								aria-label={m.tomorrow_skip_today_title()}
							>
								<FastForward />
							</Button>
						{/if}
						<Button
							variant="outline"
							size="xs"
							onclick={() => onMoveToTomorrow(item)}
							title={m.tomorrow_move_title()}
						>
							<ArrowRight class="size-3" />
							{m.tomorrow_move_btn()}
						</Button>
					</div>
				</div>
			{/each}
		</div>
	</section>
{/if}
