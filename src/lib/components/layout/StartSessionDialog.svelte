<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import Clock from '@lucide/svelte/icons/clock';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { createModalKeymap, shortcutChords } from '#lib/shortcuts/dialog.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	let selectedTodoId = $state<string>('__general__');
	let newTodoTitle = $state('');
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let listEl = $state<HTMLDivElement | null>(null);

	let optionIds = $derived<string[]>([
		...(timerFlow.startRequest?.openTodos?.map((t) => t.id) ?? []),
		'__general__'
	]);

	$effect(() => {
		if (timerFlow.startDialogOpen && timerFlow.startRequest) {
			selectedTodoId = timerFlow.startRequest.openTodos?.[0]?.id ?? '__general__';
			newTodoTitle = '';
		}
	});

	let focusMeta = $derived(
		timerFlow.startRequest ? getFocusMeta(timerFlow.startRequest.focusLevel) : null
	);

	function submitSelection() {
		if (timerFlow.busy) return;
		if (newTodoTitle.trim().length > 0) {
			timerFlow.confirmStartSelection({ newTodoTitle: newTodoTitle.trim() });
		} else {
			timerFlow.confirmStartSelection({
				todoId: selectedTodoId === '__general__' ? null : selectedTodoId
			});
		}
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		submitSelection();
	}

	function moveTodoChoice(delta: -1 | 1) {
		if (optionIds.length === 0) return;
		const idx = optionIds.indexOf(selectedTodoId);
		const nextIdx = idx < 0 ? 0 : (idx + delta + optionIds.length) % optionIds.length;
		const nextId = optionIds[nextIdx];
		selectedTodoId = nextId;
		newTodoTitle = '';
		queueMicrotask(() => {
			const btn = listEl?.querySelector<HTMLButtonElement>(`[data-todo-choice="${nextId}"]`);
			btn?.focus();
			btn?.scrollIntoView({ block: 'nearest' });
		});
	}

	const handleDialogKeydown = createModalKeymap([
		{ keys: 'Mod+Enter', run: () => formEl?.requestSubmit() },
		{ keys: shortcutChords('list.next'), run: () => moveTodoChoice(1), allowRepeat: true },
		{ keys: shortcutChords('list.prev'), run: () => moveTodoChoice(-1), allowRepeat: true },
		{
			keys: 'Enter',
			allowOnInteractive: true,
			when: (event) =>
				event.target instanceof HTMLElement &&
				(event.target.hasAttribute('data-todo-choice') || event.target === event.currentTarget),
			run: submitSelection
		}
	]);
</script>

<Dialog.Root bind:open={timerFlow.startDialogOpen}>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			queueMicrotask(() => {
				const btn = listEl?.querySelector<HTMLButtonElement>(
					`[data-todo-choice="${selectedTodoId}"]`
				);
				btn?.focus();
			});
		}}
		onkeydown={handleDialogKeydown}
		class="sm:max-w-lg"
	>
		{#if timerFlow.startRequest && focusMeta}
			<Dialog.Header class="min-w-0">
				<div class="flex min-w-0 items-center gap-2 pr-6">
					<Dialog.Title class="truncate">{timerFlow.startRequest.activityName}</Dialog.Title>
					<Badge variant="outline" class="shrink-0 gap-1.5 {focusMeta.badgeClass}">
						<span class="size-1.5 rounded-full {focusMeta.dotClass}"></span>
						{focusMeta.label}
					</Badge>
				</div>
				<Dialog.Description class="min-w-0 break-words">
					{m.start_session_desc()}
				</Dialog.Description>
			</Dialog.Header>

			<form bind:this={formEl} onsubmit={handleSubmit} class="min-w-0 space-y-4 pt-1">
				<div bind:this={listEl} class="max-h-56 min-w-0 space-y-1.5 overflow-y-auto">
					{#each timerFlow.startRequest.openTodos ?? [] as todo (todo.id)}
						<button
							type="button"
							data-todo-choice={todo.id}
							onclick={() => {
								selectedTodoId = todo.id;
								newTodoTitle = '';
							}}
							class="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {selectedTodoId ===
								todo.id && !newTodoTitle.trim()
								? 'border-foreground bg-muted/60 font-medium'
								: 'border-border hover:bg-muted/35'}"
						>
							<span class="min-w-0 flex-1 truncate">{todo.title}</span>
							{#if todo.estimatedMinutes}
								<span
									class="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums"
								>
									<Clock class="size-3" />
									~{todo.estimatedMinutes}m
								</span>
							{/if}
						</button>
					{/each}

					<button
						type="button"
						data-todo-choice="__general__"
						onclick={() => {
							selectedTodoId = '__general__';
							newTodoTitle = '';
						}}
						class="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {selectedTodoId ===
							'__general__' && !newTodoTitle.trim()
							? 'border-foreground bg-muted/60 font-medium'
							: 'border-border text-muted-foreground hover:bg-muted/35'}"
					>
						<span>{m.start_session_general()}</span>
					</button>
				</div>

				<div class="space-y-1.5">
					<Label for="quick-new-todo" class="flex items-center gap-1.5 text-muted-foreground">
						<Plus class="size-3.5" />
						{m.start_session_new_todo()}
					</Label>
					<Input
						id="quick-new-todo"
						bind:value={newTodoTitle}
						maxlength={180}
						placeholder={m.start_session_new_todo_placeholder()}
					/>
				</div>

				<Dialog.Footer>
					<Button type="button" variant="ghost" onclick={() => (timerFlow.startDialogOpen = false)}>
						{m.common_cancel()}
					</Button>
					<Button type="submit" disabled={timerFlow.busy}>
						<Play class="size-4" />
						{m.activities_start()}
						<Kbd.Root
							class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
						>
							↵
						</Kbd.Root>
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
