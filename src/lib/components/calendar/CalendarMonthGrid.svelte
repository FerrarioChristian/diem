<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDuration, formatMinutes } from '#lib/utils/duration.js';
	import type { CalendarDayView } from '#lib/server/services/calendar.service.js';
	import {
		buildFilteredDayItems,
		CAPACITY_BADGE_META,
		type CalendarFilters,
		type UnifiedCalendarItem
	} from './calendar-layout.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		days: CalendarDayView[];
		filters: CalendarFilters;
		onSelectDay: (day: CalendarDayView) => void;
		onAddForDate: (dateStr: string) => void;
	}

	let { days, filters, onSelectDay, onAddForDate }: Props = $props();

	const HEADERS = [
		() => m.calendar_day_mon(),
		() => m.calendar_day_tue(),
		() => m.calendar_day_wed(),
		() => m.calendar_day_thu(),
		() => m.calendar_day_fri(),
		() => m.calendar_day_sat(),
		() => m.calendar_day_sun()
	];

	function pillClass(item: UnifiedCalendarItem): string {
		const done = item.completed ? 'line-through opacity-60' : '';
		if (item.kind === 'EVENT') {
			return `border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300 ${done}`;
		}
		return `border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300 ${done}`;
	}
</script>

<Card.Root class="gap-0 overflow-hidden py-0">
	<div class="grid grid-cols-7 border-b bg-muted/35">
		{#each HEADERS as dayName, idx (idx)}
			<div class="px-2 py-2 text-center text-xs font-medium text-muted-foreground uppercase">
				{dayName()}
			</div>
		{/each}
	</div>

	<div class="grid grid-cols-7 divide-x divide-y divide-border/60">
		{#each days as day (day.date)}
			{@const { scheduled, anytime } = buildFilteredDayItems(day, filters)}
			{@const nonRoutineItems = [...scheduled, ...anytime].filter((i) => i.kind !== 'ROUTINE')}
			{@const routineItems = [...scheduled, ...anytime].filter((i) => i.kind === 'ROUTINE')}
			{@const routinesDone = routineItems.filter((r) => r.completed).length}
			{@const routinesTotal = routineItems.length}
			{@const capMeta = CAPACITY_BADGE_META[day.capacityStatus]}
			<div
				role="button"
				tabindex="0"
				onclick={() => onSelectDay(day)}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						onSelectDay(day);
					}
				}}
				class="group flex min-h-34 cursor-pointer flex-col gap-1.5 p-2 text-left transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {!day.isCurrentPeriod
					? 'bg-muted/20 opacity-55'
					: ''} {day.isToday ? 'bg-primary/[0.03]' : ''}"
			>
				<div class="flex items-center justify-between gap-1">
					<span
						class="inline-flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums {day.isToday
							? 'bg-primary font-semibold text-primary-foreground'
							: 'text-foreground'}"
					>
						{day.dayOfMonth}
					</span>

					<div class="flex items-center gap-1">
						{#if day.trackedSeconds > 0}
							<span class="text-xs font-medium text-blue-600 tabular-nums dark:text-blue-400">
								{formatDuration(day.trackedSeconds, { showSeconds: false })}
							</span>
						{:else if day.plannedTotalMinutes > 0}
							<span
								class="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums"
								title={m.calendar_day_planned_tooltip({
									status: capMeta.label,
									duration: formatMinutes(day.plannedTotalMinutes)
								})}
							>
								<span class="size-1.5 rounded-full {capMeta.dotClass}"></span>
								{formatMinutes(day.plannedTotalMinutes)}
							</span>
						{/if}

						<Button
							variant="ghost"
							size="icon-xs"
							class="size-5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
							onclick={(e) => {
								e.stopPropagation();
								onAddForDate(day.date);
							}}
							aria-label={m.calendar_add_item_aria()}
						>
							<Plus class="size-3" />
						</Button>
					</div>
				</div>

				<div class="flex flex-1 flex-col gap-1 overflow-hidden">
					{#each nonRoutineItems.slice(0, 3) as item (item.uid)}
						<div
							class="truncate rounded border px-1.5 py-0.5 text-xs {pillClass(item)}"
							title={item.time ? `${item.time} ${item.title}` : item.title}
						>
							{#if item.time}
								<span class="mr-1 font-medium tabular-nums opacity-80">{item.time}</span>
							{/if}
							{item.title}
						</div>
					{/each}

					{#if nonRoutineItems.length > 3}
						<span class="px-1 text-xs text-muted-foreground tabular-nums">
							{m.calendar_more_count({ count: String(nonRoutineItems.length - 3) })}
						</span>
					{/if}

					{#if routinesTotal > 0}
						{@const allDone = routinesDone === routinesTotal}
						<div
							class="mt-auto truncate rounded px-1.5 py-0.5 text-xs font-medium tabular-nums {allDone
								? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
								: 'bg-muted/70 text-muted-foreground'}"
						>
							{m.calendar_routines_fraction({
								done: String(routinesDone),
								total: String(routinesTotal)
							})}
						</div>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</Card.Root>
