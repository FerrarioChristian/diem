<script lang="ts">
	import { goto } from '$app/navigation';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Timer from '@lucide/svelte/icons/timer';
	import Star from '@lucide/svelte/icons/star';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Hash from '@lucide/svelte/icons/hash';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { pomodoro } from '#lib/stores/pomodoro.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { QuickStartActivityView } from '#lib/server/services/today.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		activities: QuickStartActivityView[];
		hasFavoriteActivities: boolean;
		totalQuickActivitiesCount: number;
		onToggleFavorite: (act: QuickStartActivityView) => void;
	}

	let { activities, hasFavoriteActivities, totalQuickActivitiesCount, onToggleFavorite }: Props =
		$props();

	function buildActivityMenuEntries(
		act: QuickStartActivityView,
		includePrimary: boolean
	): ActionMenuInput[] {
		return [
			...(includePrimary
				? [
						act.isRunning
							? {
									label: m.activities_stop(),
									icon: Square,
									iconClass: 'fill-current text-destructive',
									onSelect: () => timerFlow.requestStopByActivityId(act.id, act.name)
								}
							: {
									label: m.activities_start(),
									icon: Play,
									onSelect: () =>
										timerFlow.requestStart({
											activityId: act.id,
											activityName: act.name,
											focusLevel: act.focusLevel,
											openTodos: act.openTodos
										})
								}
					]
				: []),
			{
				label: m.activities_pomodoro(),
				icon: Timer,
				iconClass: 'text-amber-500',
				onSelect: () =>
					pomodoro.openForActivity(act.id, act.name, {
						focusLevel: act.focusLevel,
						openTodos: act.openTodos
					})
			},
			{
				label: act.isFavorite ? m.today_unpin_quick_start() : m.today_pin_quick_start(),
				icon: Star,
				iconClass: act.isFavorite ? 'fill-amber-400 text-amber-400' : '',
				onSelect: () => onToggleFavorite(act)
			},
			{ type: 'separator' },
			{
				label: m.tomorrow_row_open_details(),
				icon: ExternalLink,
				onSelect: () => void goto(`/activities/${act.id}`)
			}
		];
	}
</script>

<section class="space-y-2">
	<div class="flex items-center justify-between">
		<div class="flex items-center gap-1.5">
			<Star class="size-3.5 fill-amber-400 text-amber-400" />
			<h2 class="text-sm font-semibold tracking-tight">{m.today_quick_start_heading()}</h2>
		</div>
		<Button href="/activities" variant="ghost" size="xs">
			{m.today_all_activities_btn()}
		</Button>
	</div>

	{#if !hasFavoriteActivities && totalQuickActivitiesCount > 0}
		<p class="text-xs text-muted-foreground">
			{m.today_quick_start_hint()}
		</p>
	{/if}

	{#if activities.length === 0}
		<p class="py-3 text-xs text-muted-foreground">{m.today_quick_start_empty()}</p>
	{:else}
		<div class="border-t">
			{#each activities as act (act.id)}
				{@const focus = getFocusMeta(act.focusLevel)}
				<ContextMenu.Root>
					<ContextMenu.Trigger>
						{#snippet child({ props })}
							<div
								{...props}
								class="group -mx-2 flex items-center justify-between gap-2.5 px-2 py-2.5 transition-colors hover:bg-muted/20"
							>
								<div class="flex min-w-0 flex-1 items-start gap-2.5">
									{#if act.isRunning}
										<Button
											type="button"
											variant="destructive"
											size="icon"
											disabled={timerFlow.busy}
											onclick={() => timerFlow.requestStopByActivityId(act.id, act.name)}
											class="mt-0.5 shrink-0"
											title={m.activities_stop()}
											aria-label={m.activities_stop()}
										>
											<Square class="size-3 fill-current" />
										</Button>
									{:else}
										<Button
											type="button"
											variant="default"
											size="icon"
											disabled={timerFlow.busy}
											onclick={() =>
												timerFlow.requestStart({
													activityId: act.id,
													activityName: act.name,
													focusLevel: act.focusLevel,
													openTodos: act.openTodos
												})}
											class="mt-0.5 shrink-0"
											title={m.activities_start()}
											aria-label={m.activities_start()}
										>
											<Play class="size-3.5 fill-current" />
										</Button>
									{/if}

									<div class="min-w-0 flex-1">
										<div class="flex items-center gap-1.5">
											<span class="size-2 shrink-0 rounded-full {focus.dotClass}"></span>
											<a
												href="/activities/{act.id}"
												class="truncate text-sm font-medium hover:underline"
											>
												{act.name}
											</a>
										</div>
										<div
											class="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
										>
											{#if act.categoryName}
												<span class="inline-flex items-center gap-1">
													<CategoryIcon icon={act.categoryIcon} class="size-3 opacity-80" />
													{act.categoryName}
												</span>
											{/if}
											{#each act.tags as tag (tag.id)}
												<span class="inline-flex items-center gap-0.5">
													<Hash class="size-2.5 opacity-70" />{tag.name}
												</span>
											{/each}
										</div>
									</div>
								</div>

								<div class="flex shrink-0 items-center">
									<DropdownMenu.Root>
										<DropdownMenu.Trigger>
											{#snippet child({ props })}
												<Button
													{...props}
													variant="ghost"
													size="icon"
													class="text-muted-foreground transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100 lg:data-[state=open]:opacity-100"
													aria-label={m.common_actions()}
												>
													<MoreHorizontal class="size-4" />
												</Button>
											{/snippet}
										</DropdownMenu.Trigger>
										<DropdownMenu.Content align="end">
											<ActionMenuItems
												variant="dropdown"
												entries={buildActivityMenuEntries(act, false)}
											/>
										</DropdownMenu.Content>
									</DropdownMenu.Root>
								</div>
							</div>
						{/snippet}
					</ContextMenu.Trigger>
					<ContextMenu.Content>
						<ActionMenuItems variant="context" entries={buildActivityMenuEntries(act, true)} />
					</ContextMenu.Content>
				</ContextMenu.Root>
			{/each}
		</div>
	{/if}
</section>
