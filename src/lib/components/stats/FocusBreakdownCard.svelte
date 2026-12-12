<script lang="ts">
	import { formatDuration } from '#lib/utils/duration.js';
	import { FOCUS_LEVEL_META } from '#lib/utils/focus.js';
	import type { FocusBreakdownItem } from '#lib/server/services/analytics.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		breakdown: FocusBreakdownItem[];
		class?: string;
	}

	let { breakdown, class: className = '' }: Props = $props();
	let hasData = $derived(breakdown.some((b) => b.seconds > 0));
</script>

<div class="flex flex-col justify-between rounded-2xl border bg-card/30 p-5 {className}">
	<div class="space-y-1">
		<h2 class="text-sm font-semibold tracking-tight">{m.stats_focus_title()}</h2>
		<p class="text-xs text-muted-foreground">{m.stats_focus_desc()}</p>
	</div>

	<div class="mt-5 flex-1">
		{#if !hasData}
			<div class="flex h-44 items-center justify-center text-sm text-muted-foreground">
				{m.stats_focus_empty()}
			</div>
		{:else}
			<div class="space-y-5">
				<div class="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted/60">
					{#each breakdown as item (item.level)}
						{#if item.percent > 0}
							<div
								class="h-full first:rounded-l-full last:rounded-r-full {FOCUS_LEVEL_META[item.level]
									.barClass}"
								style="width: {item.percent}%"
							></div>
						{/if}
					{/each}
				</div>

				<div class="space-y-3.5">
					{#each breakdown as item (item.level)}
						{@const meta = FOCUS_LEVEL_META[item.level]}
						<div class="space-y-1.5">
							<div class="flex items-center justify-between text-sm">
								<span class="flex items-center gap-2 font-medium">
									<span class="size-2 rounded-full {meta.dotClass}"></span>
									{meta.label}
								</span>
								<span class="font-mono text-sm tabular-nums">
									{formatDuration(item.seconds)}
									<span class="ml-1 text-xs text-muted-foreground">{item.percent}%</span>
								</span>
							</div>
							<div class="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
								<div
									class="h-full rounded-full transition-all {meta.barClass}"
									style="width: {item.percent}%"
								></div>
							</div>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>
</div>
