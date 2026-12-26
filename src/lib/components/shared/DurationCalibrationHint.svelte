<script lang="ts">
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { DurationCalibration } from '#lib/domain/calibration.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		calibration: DurationCalibration;
		variant?: 'inline' | 'button';
		disabled?: boolean;
		onApply: (minutes: number) => void;
	}

	let { calibration, variant = 'inline', disabled = false, onApply }: Props = $props();
</script>

{#if calibration.shouldSuggest}
	{#if variant === 'button'}
		<Button
			type="button"
			variant="outline"
			size="xs"
			{disabled}
			onclick={() => onApply(calibration.suggestedMinutes)}
		>
			<SlidersHorizontal class="size-3" />
			{m.routines_detail_set_minutes({ minutes: String(calibration.suggestedMinutes) })}
		</Button>
	{:else}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-2.5 py-1.5 text-xs"
		>
			<span class="text-muted-foreground tabular-nums">
				{m.calibration_historical_avg({
					minutes: String(Math.round(calibration.averageMinutes)),
					count: String(calibration.sampleCount)
				})}
			</span>
			<Button
				type="button"
				variant="outline"
				size="xs"
				{disabled}
				onclick={() => onApply(calibration.suggestedMinutes)}
			>
				<SlidersHorizontal class="size-3" />
				{m.calibration_use_minutes({ minutes: String(calibration.suggestedMinutes) })}
			</Button>
		</div>
	{/if}
{/if}
