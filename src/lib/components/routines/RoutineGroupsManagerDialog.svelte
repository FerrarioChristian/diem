<script lang="ts">
	import { enhance } from '$app/forms';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { getTimeSlotMeta } from '#lib/ui/focus.js';
	import type { RoutineGroupView } from '#lib/server/services/routine-group.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		groups: RoutineGroupView[];
		onCreateGroup: () => void;
		onEditGroup: (group: RoutineGroupView) => void;
	}

	let { open = $bindable(), groups, onCreateGroup, onEditGroup }: Props = $props();

	let deletingGroup = $state<RoutineGroupView | null>(null);
	let reassignTargetId = $state<string>('__keep__');

	let otherGroups = $derived(deletingGroup ? groups.filter((g) => g.id !== deletingGroup!.id) : []);

	let reassignOptions = $derived<ComboboxOption[]>([
		{ value: '__keep__', label: m.routines_group_keep_option() },
		...otherGroups.map((g) => ({
			value: g.id,
			label: m.routines_group_move_option({ name: g.name })
		}))
	]);

	function startDelete(group: RoutineGroupView) {
		deletingGroup = group;
		reassignTargetId = '__keep__';
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[85vh] overflow-y-auto sm:max-w-xl">
		<Dialog.Header>
			<div class="flex items-center justify-between gap-2 pr-6">
				<Dialog.Title>{m.routines_manage_groups()}</Dialog.Title>
				<Button size="sm" onclick={onCreateGroup}>
					<Plus class="size-4" />
					{m.routines_group_new()}
				</Button>
			</div>
			<Dialog.Description>
				{m.routines_groups_manage_desc()}
			</Dialog.Description>
		</Dialog.Header>

		{#if deletingGroup}
			<form
				method="POST"
				action="?/deleteGroup"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'success') {
							toast.success(m.routines_group_deleted_toast({ name: deletingGroup?.name ?? '' }));
							deletingGroup = null;
						} else if (result.type === 'failure') {
							toast.error(String(result.data?.error ?? m.routines_group_delete_error()));
						}
						await update();
					};
				}}
				class="space-y-4 rounded-xl border p-4"
			>
				<input type="hidden" name="id" value={deletingGroup.id} />
				<input
					type="hidden"
					name="reassignToGroupId"
					value={reassignTargetId === '__keep__' ? '' : reassignTargetId}
				/>

				<div class="space-y-1">
					<p class="text-sm font-medium">
						{m.routines_group_delete_confirm_title({ name: deletingGroup.name })}
					</p>
					{#if deletingGroup.routineCount > 0}
						<p class="text-sm text-muted-foreground">
							{deletingGroup.routineCount === 1
								? m.routines_group_delete_has_routines_one()
								: m.routines_group_delete_has_routines_many({
										count: String(deletingGroup.routineCount)
									})}
						</p>
					{:else}
						<p class="text-sm text-muted-foreground">{m.routines_group_delete_empty()}</p>
					{/if}
				</div>

				{#if deletingGroup.routineCount > 0 && otherGroups.length > 0}
					<Combobox
						bind:value={reassignTargetId}
						options={reassignOptions}
						placeholder={m.routines_group_choose_dest()}
						searchPlaceholder={m.filter_search_groups()}
						class="w-full"
					/>
				{/if}

				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={() => (deletingGroup = null)}>
						{m.common_cancel()}
					</Button>
					<Button type="submit" variant="destructive" size="sm">
						{m.common_delete()}
					</Button>
				</div>
			</form>
		{:else if groups.length === 0}
			<p class="py-8 text-center text-sm text-muted-foreground">{m.routines_groups_empty()}</p>
		{:else}
			<div class="divide-y">
				{#each groups as group (group.id)}
					{@const color = getCategoryColor(group.categoryColor)}
					<div class="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
						<div class="min-w-0 flex-1 space-y-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="truncate text-sm font-medium">{group.name}</span>
								<Badge variant="secondary" class="font-mono tabular-nums">
									{group.routineCount}
								</Badge>
								{#if group.categoryName}
									<Badge variant="outline" class="gap-1.5 font-normal {color.badgeClass}">
										<span class="size-1.5 rounded-full {color.dotClass}"></span>
										{group.categoryName}
									</Badge>
								{/if}
								{#if group.defaultTimeSlot !== 'FLEXIBLE'}
									<Badge variant="outline" class="font-normal text-muted-foreground">
										{getTimeSlotMeta(group.defaultTimeSlot).label}
									</Badge>
								{/if}
							</div>
							{#if group.description}
								<p class="truncate text-xs text-muted-foreground">{group.description}</p>
							{/if}
						</div>

						<div class="flex shrink-0 items-center gap-1">
							<Button
								variant="ghost"
								size="icon-sm"
								onclick={() => onEditGroup(group)}
								aria-label={m.common_edit()}
							>
								<Pencil class="size-4" />
							</Button>
							<Button
								variant="ghost"
								size="icon-sm"
								class="text-muted-foreground hover:text-destructive"
								onclick={() => startDelete(group)}
								aria-label={m.common_delete()}
							>
								<Trash2 class="size-4" />
							</Button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
