<script lang="ts">
	import { enhance } from '$app/forms';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Tags from '@lucide/svelte/icons/tags';
	import Hash from '@lucide/svelte/icons/hash';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import CategoryFormDialog from '#lib/components/categories/CategoryFormDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation, SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { handleRovingRadioKeydown, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { CATEGORY_COLORS, CATEGORY_COLOR_MAP, getCategoryColor } from '#lib/ui/colors.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let dialogOpen = $state(false);
	let editing = $state<{ id: string; name: string; color: string; icon?: string } | null>(null);
	let deletingId = $state<string | null>(null);

	let newTagName = $state('');
	let newTagColor = $state('blue');
	let addingTag = $state(false);
	let editingTag = $state<{ id: string; name: string; color: string } | null>(null);
	let editTagName = $state('');
	let editTagColor = $state('blue');
	let savingTag = $state(false);
	let deletingTagId = $state<string | null>(null);
	let newTagColorGridEl = $state<HTMLDivElement | null>(null);
	let editTagFormEl = $state<HTMLFormElement | undefined>(undefined);
	let editTagColorGridEl = $state<HTMLDivElement | null>(null);

	function openCreate() {
		editing = null;
		dialogOpen = true;
	}

	function openEdit(cat: { id: string; name: string; color: string; icon: string }) {
		editing = cat;
		dialogOpen = true;
	}

	function openEditTag(tag: { id: string; name: string; color: string }) {
		editingTag = tag;
		editTagName = tag.name;
		editTagColor = tag.color in CATEGORY_COLOR_MAP ? tag.color : 'slate';
	}

	const catNav = createListNavigation({
		getItems: () => data.categories,
		getId: (c) => c.id,
		onOpen: (c) => openEdit(c)
	});

	useShortcuts({
		'page.create': {
			run: openCreate,
			label: () => m.categories_new()
		},
		'workspace.edit': {
			run: () => {
				if (catNav.selectedItem) openEdit(catNav.selectedItem);
			},
			when: () => catNav.selectedItem !== null
		}
	});
</script>

<svelte:head>
	<title>{m.categories_title()} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-8">
	<section class="space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h1 class="text-2xl font-semibold tracking-tight">{m.categories_title()}</h1>
				<p class="text-sm text-muted-foreground">{m.categories_subtitle()}</p>
			</div>
			<Button onclick={openCreate}>
				<Plus class="size-4" />
				{m.categories_new()}
				<ShortcutHint
					id="page.create"
					variant="kbd"
					class="ml-0.5 [&>kbd>kbd]:bg-primary-foreground/15 [&>kbd>kbd]:text-primary-foreground"
				/>
			</Button>
		</div>

		<div class="overflow-hidden">
			{#if data.categories.length === 0}
				<div class="flex flex-col items-center justify-center gap-3 py-14 text-center">
					<div class="flex size-10 items-center justify-center rounded-lg bg-muted">
						<Tags class="size-5 text-muted-foreground" />
					</div>
					<p class="text-sm text-muted-foreground">{m.categories_empty()}</p>
					<Button size="sm" variant="outline" onclick={openCreate}>
						<Plus class="size-4" />
						{m.categories_new()}
					</Button>
				</div>
			{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>{m.common_name()}</Table.Head>
							<Table.Head>{m.categories_color()}</Table.Head>
							<Table.Head class="text-right">{m.categories_activity_count()}</Table.Head>
							<Table.Head class="w-28 text-right">{m.common_actions()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.categories as cat (cat.id)}
							{@const token = getCategoryColor(cat.color)}
							<Table.Row
								data-shortcut-row={cat.id}
								data-selected={catNav.isSelected(cat.id) ? 'true' : undefined}
								onclick={() => catNav.select(cat.id)}
								class={SHORTCUT_ROW_CLASS}
							>
								<Table.Cell class="font-medium">
									<div class="flex items-center gap-2.5">
										<CategoryIcon icon={cat.icon} class="size-4 shrink-0 text-muted-foreground" />
										<span>{cat.name}</span>
									</div>
								</Table.Cell>
								<Table.Cell>
									<Badge variant="outline" class="font-normal {token.badgeClass}">
										{token.label}
									</Badge>
								</Table.Cell>
								<Table.Cell class="text-right font-mono text-sm text-muted-foreground tabular-nums">
									{cat.activityCount}
								</Table.Cell>
								<Table.Cell class="text-right">
									<div class="flex items-center justify-end gap-1">
										<Button
											variant="ghost"
											size="icon-sm"
											onclick={() => openEdit(cat)}
											aria-label={m.common_edit()}
										>
											<Pencil class="size-4" />
										</Button>
										<Button
											variant="ghost"
											size="icon-sm"
											class="text-muted-foreground hover:text-destructive"
											onclick={() => (deletingId = cat.id)}
											aria-label={m.common_delete()}
										>
											<Trash2 class="size-4" />
										</Button>
									</div>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</div>
	</section>

	<section class="space-y-4">
		<div>
			<h2 class="text-lg font-semibold tracking-tight">{m.tags_heading()}</h2>
			<p class="text-sm text-muted-foreground">
				{m.tags_subtitle()}
			</p>
		</div>

		<form
			method="POST"
			action="?/createTag"
			use:enhance={() => {
				addingTag = true;
				return async ({ result, update }) => {
					addingTag = false;
					if (result.type === 'success') {
						newTagName = '';
						toast(m.tags_created_toast());
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.tags_create_error()));
					}
					await update();
				};
			}}
			class="flex flex-wrap items-center gap-2.5"
		>
			<input type="hidden" name="color" value={newTagColor} />
			<div class="relative w-full max-w-xs">
				<Hash
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					name="name"
					required
					maxlength={40}
					bind:value={newTagName}
					placeholder={m.tags_name_placeholder()}
					class="pl-8"
				/>
			</div>
			<div
				bind:this={newTagColorGridEl}
				role="radiogroup"
				tabindex={-1}
				aria-label={m.categories_color()}
				onkeydown={(e) =>
					handleRovingRadioKeydown(
						e,
						CATEGORY_COLORS,
						newTagColor as (typeof CATEGORY_COLORS)[number],
						(next) => (newTagColor = next),
						(val) =>
							newTagColorGridEl?.querySelector<HTMLButtonElement>(`[data-new-tag-color="${val}"]`)
					)}
				class="flex items-center gap-1.5"
			>
				{#each CATEGORY_COLORS as colorKey (colorKey)}
					{@const col = getCategoryColor(colorKey)}
					<button
						type="button"
						role="radio"
						aria-checked={newTagColor === colorKey}
						tabindex={newTagColor === colorKey ? 0 : -1}
						data-new-tag-color={colorKey}
						onclick={() => (newTagColor = colorKey)}
						class="flex size-6 items-center justify-center rounded-full border transition-transform {newTagColor ===
						colorKey
							? 'scale-110 border-foreground ring-2 ring-ring/40'
							: 'border-transparent hover:scale-105'}"
						title={col.label}
						aria-label={col.label}
					>
						<span class="size-3.5 rounded-full {col.dotClass}"></span>
					</button>
				{/each}
			</div>
			<Button type="submit" size="sm" disabled={addingTag}>
				<Plus class="size-4" />
				{m.tags_add_btn()}
			</Button>
		</form>

		{#if data.tags.length === 0}
			<p class="py-6 text-sm text-muted-foreground">
				{m.tags_empty()}
			</p>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.tags_col_tag()}</Table.Head>
						<Table.Head class="text-right">{m.tags_col_activities()}</Table.Head>
						<Table.Head class="text-right">{m.tags_col_routines()}</Table.Head>
						<Table.Head class="w-20 text-right">{m.common_actions()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.tags as tag (tag.id)}
						{@const token = getCategoryColor(tag.color)}
						<Table.Row>
							<Table.Cell>
								<Badge variant="outline" class="gap-1 font-normal {token.badgeClass}">
									<Hash class="size-3 opacity-70" />
									{tag.name}
								</Badge>
							</Table.Cell>
							<Table.Cell class="text-right font-mono text-sm text-muted-foreground tabular-nums">
								{tag.activityCount}
							</Table.Cell>
							<Table.Cell class="text-right font-mono text-sm text-muted-foreground tabular-nums">
								{tag.routineCount}
							</Table.Cell>
							<Table.Cell class="text-right">
								<div class="flex items-center justify-end gap-1">
									<Button
										variant="ghost"
										size="icon-sm"
										onclick={() => openEditTag(tag)}
										aria-label={m.tags_edit_title()}
									>
										<Pencil class="size-4" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										class="text-muted-foreground hover:text-destructive"
										onclick={() => (deletingTagId = tag.id)}
										aria-label={m.common_delete()}
									>
										<Trash2 class="size-4" />
									</Button>
								</div>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</section>
</div>

<CategoryFormDialog
	bind:open={dialogOpen}
	{editing}
	onClose={() => {
		dialogOpen = false;
		editing = null;
	}}
/>

<Dialog.Root
	open={editingTag !== null}
	onOpenChange={(v) => {
		if (!v) editingTag = null;
	}}
>
	<Dialog.Content onkeydown={(e) => submitFormOnModEnter(e, editTagFormEl)} class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{m.tags_edit_title()}</Dialog.Title>
		</Dialog.Header>

		<form
			bind:this={editTagFormEl}
			method="POST"
			action="?/updateTag"
			use:enhance={() => {
				savingTag = true;
				return async ({ result, update }) => {
					savingTag = false;
					if (result.type === 'success') {
						editingTag = null;
						toast(m.tags_updated_toast());
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.tags_update_error()));
					}
					await update();
				};
			}}
			class="space-y-4 pt-2"
		>
			<input type="hidden" name="id" value={editingTag?.id ?? ''} />
			<input type="hidden" name="color" value={editTagColor} />

			<div class="space-y-1.5">
				<Label for="edit-tag-name">{m.common_name()}</Label>
				<Input id="edit-tag-name" name="name" required maxlength={40} bind:value={editTagName} />
			</div>

			<div class="space-y-2">
				<Label>{m.categories_color()}</Label>
				<div
					bind:this={editTagColorGridEl}
					role="radiogroup"
					tabindex={-1}
					aria-label={m.categories_color()}
					onkeydown={(e) =>
						handleRovingRadioKeydown(
							e,
							CATEGORY_COLORS,
							editTagColor as (typeof CATEGORY_COLORS)[number],
							(next) => (editTagColor = next),
							(val) =>
								editTagColorGridEl?.querySelector<HTMLButtonElement>(
									`[data-edit-tag-color="${val}"]`
								)
						)}
					class="grid grid-cols-4 gap-2"
				>
					{#each CATEGORY_COLORS as colorKey (colorKey)}
						{@const token = CATEGORY_COLOR_MAP[colorKey]}
						<button
							type="button"
							role="radio"
							aria-checked={editTagColor === colorKey}
							tabindex={editTagColor === colorKey ? 0 : -1}
							data-edit-tag-color={colorKey}
							onclick={() => (editTagColor = colorKey)}
							class="flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors {editTagColor ===
							colorKey
								? 'border-foreground bg-muted/70'
								: 'border-border hover:bg-muted/40'}"
						>
							<span class="size-2.5 shrink-0 rounded-full {token.dotClass}"></span>
							<span class="truncate">{token.label}</span>
						</button>
					{/each}
				</div>
			</div>

			<Dialog.Footer class="pt-2">
				<Button type="button" variant="ghost" onclick={() => (editingTag = null)}>
					{m.common_cancel()}
				</Button>
				<Button type="submit" disabled={savingTag}>{m.common_save()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root
	open={deletingId !== null}
	onOpenChange={(v) => {
		if (!v) deletingId = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.categories_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.categories_delete_confirm_desc()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/delete"
				use:enhance={() => {
					return async ({ result, update }) => {
						deletingId = null;
						if (result.type === 'success') toast(m.categories_deleted_toast());
						await update();
					};
				}}
			>
				<input type="hidden" name="id" value={deletingId ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={deletingTagId !== null}
	onOpenChange={(v) => {
		if (!v) deletingTagId = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.tags_delete_title()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.tags_delete_desc()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/deleteTag"
				use:enhance={() => {
					return async ({ result, update }) => {
						deletingTagId = null;
						if (result.type === 'success') toast(m.tags_deleted_toast());
						await update();
					};
				}}
			>
				<input type="hidden" name="id" value={deletingTagId ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
