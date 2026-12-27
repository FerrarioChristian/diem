<script lang="ts">
	import { BarChart } from 'layerchart';
	import * as Chart from '#lib/components/ui/chart/index.js';
	import type { CategoryBreakdownItem } from '#lib/domain/stats.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		breakdown: CategoryBreakdownItem[];
	}

	let { breakdown }: Props = $props();

	let chartData = $derived(
		breakdown.map((item) => ({
			category: item.categoryId === null ? m.common_uncategorized() : item.categoryName,
			hours: item.hours,
			seconds: item.seconds,
			colorHex: getCategoryColor(item.color).hex
		}))
	);

	let colorRange = $derived(chartData.map((d) => d.colorHex));

	const chartConfig = {
		hours: {
			label: m.stats_chart_hours(),
			color: 'var(--chart-1)'
		}
	} satisfies Chart.ChartConfig;
</script>

{#if chartData.length === 0}
	<div class="flex h-60 items-center justify-center px-6 text-center text-sm text-muted-foreground">
		{m.dashboard_category_chart_empty()}
	</div>
{:else}
	<div class="space-y-4">
		<Chart.Container config={chartConfig} class="h-64 w-full">
			<BarChart
				data={chartData}
				x="category"
				y="hours"
				c="category"
				cRange={colorRange}
				props={{
					bars: { radius: 8, rounded: 'top', strokeWidth: 0, fillOpacity: 0.9 },
					grid: { y: true, x: false },
					yAxis: { format: (v: number) => `${v}h` }
				}}
			>
				{#snippet tooltip()}
					<Chart.Tooltip>
						{#snippet formatter({ item })}
							{@const hours = Number(item.value ?? 0)}
							<div class="flex w-full items-center justify-between gap-4">
								<span class="text-muted-foreground">{m.stats_chart_tracked()}</span>
								<span class="font-mono font-medium tabular-nums">
									{formatDuration(Math.round(hours * 3600))}
								</span>
							</div>
						{/snippet}
					</Chart.Tooltip>
				{/snippet}
			</BarChart>
		</Chart.Container>

		<div class="flex flex-wrap gap-2 pt-1">
			{#each breakdown as item (item.categoryId ?? '__uncategorized__')}
				{@const token = getCategoryColor(item.color)}
				<div
					class="flex items-center gap-1.5 rounded-md border border-border/70 px-2.5 py-1 text-xs"
				>
					<span class="size-2 rounded-full {token.dotClass}"></span>
					<span class="font-medium">
						{item.categoryId === null ? m.common_uncategorized() : item.categoryName}
					</span>
					<span class="font-mono text-muted-foreground tabular-nums">
						{formatDuration(item.seconds)}
					</span>
				</div>
			{/each}
		</div>
	</div>
{/if}
