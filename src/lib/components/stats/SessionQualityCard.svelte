<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import type { FocusQualityRating, SessionQualitySummary } from '#lib/domain/stats.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		summary: SessionQualitySummary;
		class?: string;
	}

	let { summary, class: className = '' }: Props = $props();

	const LEVEL_META: Record<
		FocusQualityRating,
		{ label: () => string; dotClass: string; barClass: string }
	> = {
		3: {
			label: m.session_quality_deep,
			dotClass: 'bg-emerald-500',
			barClass: 'bg-emerald-500'
		},
		2: {
			label: m.session_quality_steady,
			dotClass: 'bg-sky-500',
			barClass: 'bg-sky-500'
		},
		1: {
			label: m.session_quality_distracted,
			dotClass: 'bg-amber-500',
			barClass: 'bg-amber-500'
		}
	};

	let hasData = $derived(summary.ratedSessionsCount > 0);
</script>

<div class="flex flex-col justify-between rounded-2xl border bg-card/30 p-5 {className}">
	<div class="flex flex-wrap items-start justify-between gap-2">
		<div class="space-y-1">
			<h2 class="text-sm font-semibold tracking-tight">{m.stats_quality_title()}</h2>
			<p class="text-xs text-muted-foreground">
				{#if hasData}
					{m.stats_quality_desc({
						rated: String(summary.ratedSessionsCount),
						total: String(summary.totalSessionsCount)
					})}
				{:else}
					{m.stats_quality_empty()}
				{/if}
			</p>
		</div>

		{#if hasData}
			<Badge variant="secondary" class="font-mono text-xs tabular-nums">
				{m.stats_quality_deep_share({ percent: String(summary.deepFocusPercent) })}
			</Badge>
		{/if}
	</div>

	{#if hasData}
		<div class="mt-5 space-y-5">
			<div class="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted/60">
				{#each summary.levels as item (item.rating)}
					{#if item.percent > 0}
						<div
							class="h-full first:rounded-l-full last:rounded-r-full {LEVEL_META[item.rating]
								.barClass}"
							style="width: {item.percent}%"
						></div>
					{/if}
				{/each}
			</div>

			<div class="grid gap-3.5 sm:grid-cols-3">
				{#each summary.levels as item (item.rating)}
					{@const meta = LEVEL_META[item.rating]}
					<div class="space-y-1.5 rounded-xl border bg-background/40 px-3 py-2.5">
						<div class="flex items-center justify-between gap-2 text-sm">
							<span class="flex items-center gap-2 font-medium">
								<span class="size-2 rounded-full {meta.dotClass}"></span>
								{meta.label()}
							</span>
							<span class="font-mono text-xs text-muted-foreground tabular-nums">
								{item.percent}%
							</span>
						</div>
						<div class="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
							<span class="font-mono font-medium text-foreground tabular-nums">
								{formatDuration(item.seconds)}
							</span>
							<span class="tabular-nums">
								{item.sessionCount === 1
									? m.stats_quality_session_one()
									: m.stats_quality_sessions_count({ count: String(item.sessionCount) })}
							</span>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>
