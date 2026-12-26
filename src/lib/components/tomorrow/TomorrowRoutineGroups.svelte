<script lang="ts">
	import Layers from '@lucide/svelte/icons/layers';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import { formatDuration } from '#lib/utils/duration.js';
	import type { TomorrowRoutineGroupSummary } from '#lib/server/services/tomorrow.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		groups: TomorrowRoutineGroupSummary[];
		selectedGroupFilterId: string | null;
		onSelectGroupFilter: (groupId: string | null) => void;
	}

	let { groups, selectedGroupFilterId, onSelectGroupFilter }: Props = $props();
</script>

{#if groups.length > 0}
	<section class="space-y-2.5">
		<div class="flex items-center gap-1.5">
			<Layers class="size-3.5 text-indigo-500" />
			<h2 class="text-sm font-semibold tracking-tight">{m.tomorrow_groups_heading()}</h2>
		</div>

		<div class="space-y-1.5">
			{#each groups as grp (grp.groupId)}
				{@const isFiltered = selectedGroupFilterId === grp.groupId}
				<button
					type="button"
					onclick={() => onSelectGroupFilter(isFiltered ? null : grp.groupId)}
					class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors {isFiltered
						? 'border-indigo-500/50 bg-indigo-500/5'
						: 'bg-card hover:bg-muted/30'}"
				>
					<div class="min-w-0">
						<div class="flex items-center gap-1.5">
							<CategoryIcon
								icon={grp.categoryIcon}
								class="size-3.5 shrink-0 text-muted-foreground"
							/>
							<span class="truncate text-sm font-medium">{grp.name}</span>
							{#if grp.preferredTime}
								<Badge variant="outline" class="h-4 px-1 text-xs font-normal tabular-nums">
									{grp.preferredTime}
								</Badge>
							{/if}
						</div>
					</div>
					<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
						{grp.routineCount} · ~{formatDuration(grp.totalEstimatedMinutes * 60)}
					</span>
				</button>
			{/each}
		</div>
	</section>
{/if}
