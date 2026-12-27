<script lang="ts">
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import type { TomorrowUpcomingRoutine } from '#lib/server/services/tomorrow.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		routines: TomorrowUpcomingRoutine[];
		onPullToTomorrow: (routineId: string, routineName: string) => void;
	}

	let { routines, onPullToTomorrow }: Props = $props();
</script>

{#if routines.length > 0}
	<section class="space-y-2.5">
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-1.5">
				<CalendarPlus class="size-3.5 text-emerald-500" />
				<h2 class="text-sm font-semibold tracking-tight">
					{m.tomorrow_upcoming_heading({ count: String(routines.length) })}
				</h2>
			</div>
			<Button href="/routines" variant="ghost" size="xs">{m.nav_routines()}</Button>
		</div>
		<p class="text-xs text-muted-foreground">
			{m.tomorrow_upcoming_desc()}
		</p>

		<div class="max-h-60 overflow-y-auto border-t">
			{#each routines as up (up.id)}
				{@const focus = getFocusMeta(up.focusLevel)}
				<div class="flex items-center justify-between gap-2 py-2">
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5">
							<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
							<a href="/routines/{up.id}" class="truncate text-sm font-medium hover:underline">
								{up.name}
							</a>
						</div>
						<div class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
							<span>
								{m.tomorrow_upcoming_in_days({ days: String(up.daysAfterTomorrow) })} ({up.projectedDate.slice(
									5
								)})
							</span>
							<span class="tabular-nums">· ~{up.estimatedMinutes}m</span>
						</div>
					</div>

					<Button variant="outline" size="xs" onclick={() => onPullToTomorrow(up.id, up.name)}>
						<CalendarPlus class="size-3" />
						{m.tomorrow_pull_btn()}
					</Button>
				</div>
			{/each}
		</div>
	</section>
{/if}
