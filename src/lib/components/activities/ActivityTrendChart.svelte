<script lang="ts">
	import { BarChart } from 'layerchart';
	import * as Chart from '#lib/components/ui/chart/index.js';
	import type { DailyTrendPoint } from '#lib/domain/stats.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { getCategoryColor } from '#lib/utils/colors.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		data: DailyTrendPoint[];
		categoryColor: string;
	}

	let { data, categoryColor }: Props = $props();

	let colorToken = $derived(getCategoryColor(categoryColor));
	let chartConfig = $derived({
		hours: {
			label: m.stats_chart_tracked_hours(),
			color: colorToken.hex
		}
	} satisfies Chart.ChartConfig);

	let hasData = $derived(data.some((d) => d.seconds > 0));
</script>

{#if !hasData}
	<div class="flex h-44 items-center justify-center text-sm text-muted-foreground">
		{m.stats_activity_empty()}
	</div>
{:else}
	<Chart.Container config={chartConfig} class="h-48 w-full">
		<BarChart
			{data}
			x="label"
			y="hours"
			series={[{ key: 'hours', label: m.stats_chart_hours(), color: colorToken.hex }]}
			props={{
				bars: { radius: 6, rounded: 'top', strokeWidth: 0, fillOpacity: 0.9 },
				grid: { y: true, x: false },
				xAxis: { format: (d: string) => d },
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
{/if}
