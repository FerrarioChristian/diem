<script lang="ts">
	import Flame from '@lucide/svelte/icons/flame';
	import Trophy from '@lucide/svelte/icons/trophy';
	import CheckCheck from '@lucide/svelte/icons/check-check';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import * as Card from '#lib/components/ui/card/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import { buildConsistencyHeatmap, type HeatmapCompletionInput } from '#lib/domain/heatmap.js';
	import { getIntlLocale } from '#lib/utils/i18n.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		rawCompletions: HeatmapCompletionInput[];
		routines?: Array<{ id: string; name: string; sessionGroup: string }>;
		todayStr: string;
		routineId?: string | null;
		showRoutineFilter?: boolean;
		showStats?: boolean;
	}

	let {
		rawCompletions,
		routines = [],
		todayStr,
		routineId = null,
		showRoutineFilter = true,
		showStats = true
	}: Props = $props();

	let selectedRoutineId = $state<string>('all');

	let routineOptions = $derived<ComboboxOption[]>([
		{ value: 'all', label: m.heatmap_filter_all() },
		...routines.map((r) => ({
			value: r.id,
			label: `${r.name} (${r.sessionGroup})`,
			keywords: [r.name, r.sessionGroup]
		}))
	]);

	let effectiveRoutineId = $derived(
		routineId ?? (selectedRoutineId === 'all' ? null : selectedRoutineId)
	);

	let heatmap = $derived(
		buildConsistencyHeatmap({
			completions: rawCompletions,
			todayStr,
			weeks: 26,
			routineId: effectiveRoutineId
		})
	);

	const DAY_LABELS = $derived([
		m.calendar_day_mon(),
		'',
		m.calendar_day_wed(),
		'',
		m.calendar_day_fri(),
		'',
		m.calendar_day_sun()
	]);

	const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
		0: 'bg-muted/80 border-border/40',
		1: 'bg-emerald-200 dark:bg-emerald-950 border-emerald-300/60 dark:border-emerald-900',
		2: 'bg-emerald-400 dark:bg-emerald-800 border-emerald-500/50 dark:border-emerald-700',
		3: 'bg-emerald-500 dark:bg-emerald-600 border-emerald-600/50 dark:border-emerald-500',
		4: 'bg-emerald-600 dark:bg-emerald-400 border-emerald-700/50 dark:border-emerald-300'
	};

	const MONTH_NAMES = $derived.by(() => {
		const fmt = new Intl.DateTimeFormat(getIntlLocale(), { month: 'short', timeZone: 'UTC' });
		return Array.from({ length: 12 }, (_, idx) => {
			const label = fmt.format(new Date(Date.UTC(2026, idx, 1)));
			return label.charAt(0).toUpperCase() + label.slice(1);
		});
	});

	function monthLabelForCol(weekIdx: number): string {
		const firstCell = heatmap.weeks[weekIdx]?.[0];
		if (!firstCell) return '';
		const monthNum = Number(firstCell.date.slice(5, 7));
		if (weekIdx === 0) return MONTH_NAMES[monthNum - 1] ?? '';
		const prevMonthNum = Number(heatmap.weeks[weekIdx - 1]?.[0]?.date.slice(5, 7));
		return monthNum !== prevMonthNum ? (MONTH_NAMES[monthNum - 1] ?? '') : '';
	}
</script>

<Card.Root>
	<Card.Header class="flex flex-row flex-wrap items-center justify-between gap-3">
		<div class="flex flex-col gap-0.5">
			<Card.Title>{m.heatmap_title()}</Card.Title>
			<Card.Description>{m.heatmap_subtitle()}</Card.Description>
		</div>

		{#if showRoutineFilter && !routineId && routines.length > 0}
			<Combobox
				bind:value={selectedRoutineId}
				options={routineOptions}
				placeholder={m.heatmap_filter_all()}
				searchPlaceholder={m.routines_search_placeholder()}
				class="h-8 min-w-52"
				popoverClass="min-w-64"
				ariaLabel={m.heatmap_filter_aria()}
			/>
		{/if}
	</Card.Header>

	<Card.Content class="flex flex-col gap-4">
		{#if showStats}
			<div class="grid grid-cols-2 gap-x-6 gap-y-3 pb-1 sm:grid-cols-4">
				<div>
					<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<Flame class="size-3.5 text-amber-500" />
						{m.heatmap_current_streak()}
					</div>
					<p class="mt-1 text-lg font-semibold tabular-nums">
						{heatmap.stats.currentStreak}
						<span class="text-xs font-normal text-muted-foreground">
							{m.heatmap_days_suffix()}
						</span>
					</p>
				</div>

				<div>
					<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<Trophy class="size-3.5 text-emerald-500" />
						{m.heatmap_longest_streak()}
					</div>
					<p class="mt-1 text-lg font-semibold tabular-nums">
						{heatmap.stats.longestStreak}
						<span class="text-xs font-normal text-muted-foreground">
							{m.heatmap_days_suffix()}
						</span>
					</p>
				</div>

				<div>
					<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<CheckCheck class="size-3.5 text-blue-500" />
						{m.heatmap_total_completions()}
					</div>
					<p class="mt-1 text-lg font-semibold tabular-nums">
						{heatmap.stats.totalCompletions}
					</p>
				</div>

				<div>
					<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<CalendarCheck class="size-3.5 text-violet-500" />
						{m.heatmap_active_days()}
					</div>
					<p class="mt-1 text-lg font-semibold tabular-nums">
						{heatmap.stats.activeDays}
					</p>
				</div>
			</div>
		{/if}

		<div class="overflow-x-auto pb-1">
			<div class="inline-flex flex-col gap-1.5">
				<div class="flex gap-1 pl-9 text-xs text-muted-foreground">
					{#each heatmap.weeks as _w, wIdx (wIdx)}
						<div class="w-3.5 shrink-0 overflow-visible whitespace-nowrap">
							{monthLabelForCol(wIdx)}
						</div>
					{/each}
				</div>

				<div class="flex gap-2">
					<div class="flex w-7 flex-col justify-between py-0.5 text-xs text-muted-foreground">
						{#each DAY_LABELS as label, idx (idx)}
							<span class="h-3.5 leading-3.5">{label}</span>
						{/each}
					</div>

					<div class="flex gap-1">
						{#each heatmap.weeks as week, wIdx (wIdx)}
							<div class="flex flex-col gap-1">
								{#each week as cell (cell.date)}
									<div
										title={cell.count === 1
											? m.heatmap_cell_title_one({ date: cell.date })
											: m.heatmap_cell_title_many({ date: cell.date, count: String(cell.count) })}
										class="size-3.5 rounded-xs border transition-transform hover:scale-110 {cell.isFuture
											? 'border-transparent bg-transparent'
											: LEVEL_CLASSES[cell.level]}"
									></div>
								{/each}
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>

		<div class="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
			<span>{m.heatmap_less()}</span>
			{#each [0, 1, 2, 3, 4] as lvl (lvl)}
				<span class="size-3 rounded-xs border {LEVEL_CLASSES[lvl as 0 | 1 | 2 | 3 | 4]}"></span>
			{/each}
			<span>{m.heatmap_more()}</span>
		</div>
	</Card.Content>
</Card.Root>
