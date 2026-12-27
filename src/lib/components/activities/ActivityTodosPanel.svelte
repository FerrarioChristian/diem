<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import Plus from '@lucide/svelte/icons/plus';
	import Play from '@lucide/svelte/icons/play';
	import Timer from '@lucide/svelte/icons/timer';
	import Check from '@lucide/svelte/icons/check';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Clock from '@lucide/svelte/icons/clock';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Flag from '@lucide/svelte/icons/flag';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as ContextMenu from '#lib/components/ui/context-menu/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import DatePicker from '#lib/components/shared/DatePicker.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { createListNavigation, SHORTCUT_ROW_CLASS } from '#lib/stores/list-navigation.svelte.js';
	import { TIME_SLOT_META, type FocusLevel, type TimeSlot } from '#lib/ui/focus.js';
	import { addDays } from '#lib/utils/date.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { TodoPriority } from '#lib/server/db/schema.js';
	import type { ActivityTodoView } from '#lib/server/services/todo.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		activityId: string;
		activityName: string;
		activityFocusLevel: FocusLevel;
		activeTodoId: string | null;
		todos: ActivityTodoView[];
	}

	let { activityId, activityName, activityFocusLevel, activeTodoId, todos }: Props = $props();

	let activeTodoTab = $state<'open' | 'done'>('open');
	let optionsOpen = $state(false);
	let newTitleInputEl = $state<HTMLInputElement | null>(null);
	let newTitle = $state('');
	let newEstimate = $state('');
	let newPlannedDate = $state('');
	let newDueDate = $state('');
	let newPriority = $state<TodoPriority>('NORMAL');
	let newTimeSlot = $state<TimeSlot>('FLEXIBLE');
	let adding = $state(false);

	let hasExtraFields = $derived(
		newEstimate !== '' || newPlannedDate !== '' || newDueDate !== '' || newPriority !== 'NORMAL'
	);

	const PRIORITY_LABELS = $derived<Record<TodoPriority, string>>({
		LOW: m.todos_priority_low(),
		NORMAL: m.todos_priority_normal(),
		HIGH: m.todos_priority_high()
	});

	let todayLocalStr = $derived.by(() => {
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	});

	const pendingTodoIds = new SvelteSet<string>();

	let openTodos = $derived(todos.filter((t) => t.status !== 'DONE' && !pendingTodoIds.has(t.id)));
	let doneTodos = $derived(todos.filter((t) => t.status === 'DONE' && !pendingTodoIds.has(t.id)));
	let displayedTodos = $derived(activeTodoTab === 'done' ? doneTodos : openTodos);

	let deletingTodo = $state<ActivityTodoView | null>(null);

	let postponeTarget = $state<ActivityTodoView | null>(null);
	let postponeDate = $state('');

	async function triggerToggle(todo: ActivityTodoView) {
		if (pendingTodoIds.has(todo.id)) return;
		const wasDone = todo.status === 'DONE';
		pendingTodoIds.add(todo.id);
		try {
			const ok = await postJson(`/api/todos/${todo.id}/toggle`);
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					wasDone
						? m.todos_reopened_toast({ title: todo.title })
						: m.todos_completed_toast({ title: todo.title }),
					() => postJson(`/api/todos/${todo.id}/toggle`),
					{
						undoSuccessMessage: wasDone
							? m.todos_marked_done_again_toast({ title: todo.title })
							: m.todos_reopened_toast({ title: todo.title })
					}
				);
			} else {
				toast.error(m.todos_update_error());
			}
		} catch {
			toast.error(m.todos_update_error());
		} finally {
			pendingTodoIds.delete(todo.id);
		}
	}

	function triggerDelete(todo: ActivityTodoView) {
		deletingTodo = todo;
	}

	function tomorrowStr(): string {
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, '0');
		const todayLocal = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
		return addDays(todayLocal, 1);
	}

	async function rescheduleTodoTo(todo: ActivityTodoView, targetDate: string, isTomorrow = false) {
		const prevDate = todo.plannedDate;
		const ok = await postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: targetDate });
		if (ok) {
			postponeTarget = null;
			await invalidateAll();
			toastWithUndo(
				isTomorrow
					? m.todos_scheduled_tomorrow_toast({ title: todo.title })
					: m.todos_scheduled_for_toast({ title: todo.title, date: targetDate }),
				() => postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: prevDate }),
				{ undoSuccessMessage: m.todos_restored_schedule_toast({ title: todo.title }) }
			);
		} else {
			toast.error(m.todos_reschedule_error());
		}
	}

	function openTodoTimer(todo: ActivityTodoView) {
		timerDialog.openForActivity({
			activityId,
			title: activityName,
			focusLevel: todo.focusLevel ?? activityFocusLevel,
			preselectedTodoId: todo.id,
			defaultMinutes: todo.estimatedMinutes ?? 25
		});
	}

	const todoNav = createListNavigation({
		getItems: () => displayedTodos,
		getId: (t) => t.id,
		onOpen: (t) => {
			void goto(`/activities/${activityId}/todos/${t.id}`);
		}
	});

	useShortcuts({
		'page.create': {
			run: () => {
				newTitleInputEl?.focus();
				newTitleInputEl?.scrollIntoView({ block: 'nearest' });
			},
			label: () => m.todos_add_placeholder()
		}
	});

	useShortcuts(
		{
			'today.complete': () => {
				if (todoNav.selectedItem) void triggerToggle(todoNav.selectedItem);
			},
			'workspace.timer': {
				run: () => {
					if (todoNav.selectedItem) openTodoTimer(todoNav.selectedItem);
				},
				when: () =>
					Boolean(
						todoNav.selectedItem &&
						todoNav.selectedItem.status !== 'DONE' &&
						activeTodoId !== todoNav.selectedItem.id
					)
			},
			'today.postponeTomorrow': {
				run: () => {
					if (todoNav.selectedItem) {
						void rescheduleTodoTo(todoNav.selectedItem, tomorrowStr(), true);
					}
				},
				when: () => Boolean(todoNav.selectedItem && todoNav.selectedItem.status !== 'DONE')
			},
			'today.postponeDate': {
				run: () => {
					if (todoNav.selectedItem) {
						postponeTarget = todoNav.selectedItem;
						postponeDate = todoNav.selectedItem.plannedDate ?? '';
					}
				},
				when: () => Boolean(todoNav.selectedItem && todoNav.selectedItem.status !== 'DONE')
			}
		},
		{ when: () => todoNav.selectedItem !== null }
	);

	function buildTodoMenuEntries(
		todo: ActivityTodoView,
		isTrackingThis: boolean,
		includePrimary: boolean
	): ActionMenuInput[] {
		return [
			...(includePrimary
				? [
						todo.status !== 'DONE' &&
							!isTrackingThis && {
								label: m.routines_timer(),
								icon: Timer,
								shortcut: 'workspace.timer' as const,
								onSelect: () => openTodoTimer(todo)
							}
					]
				: []),
			{
				label: todo.status === 'DONE' ? m.todos_reopen_btn() : m.todos_mark_done(),
				icon: todo.status === 'DONE' ? RotateCcw : Check,
				iconClass: todo.status === 'DONE' ? '' : 'text-emerald-600',
				shortcut: 'today.complete',
				onSelect: () => triggerToggle(todo)
			},
			todo.status !== 'DONE' && {
				label: m.routines_postpone_tomorrow(),
				icon: CalendarArrowUp,
				shortcut: 'today.postponeTomorrow',
				onSelect: () => void rescheduleTodoTo(todo, tomorrowStr(), true)
			},
			todo.status !== 'DONE' && {
				label: m.todos_postpone_date(),
				icon: CalendarDays,
				shortcut: 'today.postponeDate',
				onSelect: () => {
					postponeTarget = todo;
					postponeDate = todo.plannedDate ?? '';
				}
			},
			{
				label: m.common_open_details(),
				icon: ExternalLink,
				shortcut: 'list.open',
				onSelect: () => void goto(`/activities/${activityId}/todos/${todo.id}`)
			},
			{ type: 'separator' },
			{
				label: m.common_delete(),
				icon: Trash2,
				variant: 'destructive',
				onSelect: () => triggerDelete(todo)
			}
		];
	}
</script>

<section id="todos" class="flex flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex items-center gap-2">
			<h2 class="text-base font-semibold tracking-tight">{m.todos_title()}</h2>
			<span class="text-xs text-muted-foreground tabular-nums">
				{m.todos_open_badge({ count: String(openTodos.length) })}
			</span>
		</div>

		<Tabs.Root
			value={activeTodoTab}
			onValueChange={(v) => {
				if (v === 'open' || v === 'done') activeTodoTab = v;
			}}
		>
			<Tabs.List class="h-8">
				<Tabs.Trigger value="open" class="text-xs tabular-nums">
					{m.todos_tab_open({ count: String(openTodos.length) })}
				</Tabs.Trigger>
				<Tabs.Trigger value="done" class="text-xs tabular-nums">
					{m.todos_tab_done({ count: String(doneTodos.length) })}
				</Tabs.Trigger>
			</Tabs.List>
		</Tabs.Root>
	</div>

	<form
		method="POST"
		action="?/createTodo"
		use:enhance={() => {
			adding = true;
			return async ({ result, update }) => {
				adding = false;
				if (result.type === 'success') {
					newTitle = '';
					newEstimate = '';
					newPlannedDate = '';
					newDueDate = '';
					newPriority = 'NORMAL';
					newTimeSlot = 'FLEXIBLE';
					optionsOpen = false;
					toast(m.todos_added_toast());
				} else if (result.type === 'failure') {
					toast.error(String(result.data?.error ?? m.todos_add_error()));
				}
				await update();
			};
		}}
		class="flex flex-col gap-2"
	>
		<input type="hidden" name="timeSlot" value={newTimeSlot} />
		<input type="hidden" name="priority" value={newPriority} />
		{#if !optionsOpen}
			<input type="hidden" name="estimatedMinutes" value={newEstimate} />
			<input type="hidden" name="plannedDate" value={newPlannedDate} />
			<input type="hidden" name="dueDate" value={newDueDate} />
		{/if}

		<div class="flex items-center gap-2">
			<Input
				bind:ref={newTitleInputEl}
				name="title"
				required
				maxlength={180}
				bind:value={newTitle}
				placeholder={m.todos_add_placeholder()}
				class="h-8 min-w-0 flex-1 text-sm"
			/>
			<Button
				type="button"
				variant={optionsOpen || hasExtraFields ? 'secondary' : 'outline'}
				size="sm"
				onclick={() => (optionsOpen = !optionsOpen)}
				aria-expanded={optionsOpen}
			>
				<SlidersHorizontal class="size-3.5" />
				<span class="hidden sm:inline">{m.todos_options_toggle()}</span>
			</Button>
			<Button type="submit" size="sm" disabled={adding}>
				<Plus class="size-3.5" />
				{m.common_add()}
			</Button>
		</div>

		{#if optionsOpen}
			<div class="grid grid-cols-2 gap-2 rounded-xl border bg-muted/20 p-2.5 sm:grid-cols-4">
				<Input
					name="estimatedMinutes"
					type="number"
					min={1}
					max={720}
					bind:value={newEstimate}
					placeholder={m.todos_min_placeholder()}
					class="h-8 text-sm"
					aria-label={m.todos_estimated_minutes_aria()}
				/>
				<Select.Root type="single" bind:value={newPriority}>
					<Select.Trigger class="h-8 w-full" aria-label={m.todos_priority_label()}>
						<span data-slot="select-value">{PRIORITY_LABELS[newPriority]}</span>
					</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="HIGH" label={m.todos_priority_high()} />
							<Select.Item value="NORMAL" label={m.todos_priority_normal()} />
							<Select.Item value="LOW" label={m.todos_priority_low()} />
						</Select.Group>
					</Select.Content>
				</Select.Root>
				<DatePicker
					name="plannedDate"
					bind:value={newPlannedDate}
					placeholder={m.session_wrap_planned_date()}
					class="h-8 w-full"
					ariaLabel={m.todos_planned_date_aria()}
				/>
				<DatePicker
					name="dueDate"
					bind:value={newDueDate}
					placeholder={m.todos_due_date_label()}
					class="h-8 w-full"
					ariaLabel={m.todos_due_date_label()}
				/>
			</div>
		{/if}
	</form>

	{#if displayedTodos.length === 0}
		<div class="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
			{activeTodoTab === 'done' ? m.todos_empty_done() : m.todos_empty()}
		</div>
	{:else}
		<div class="divide-y divide-border/50 border-t">
			{#each displayedTodos as todo (todo.id)}
				{@const isTrackingThis = activeTodoId === todo.id}
				<ContextMenu.Root>
					<ContextMenu.Trigger>
						{#snippet child({ props })}
							<div
								{...props}
								data-shortcut-row={todo.id}
								data-selected={todoNav.isSelected(todo.id) ? 'true' : undefined}
								onclick={() => todoNav.select(todo.id)}
								class="group -mx-2 flex items-center justify-between gap-3 px-2 py-3 transition-colors hover:bg-muted/20 {SHORTCUT_ROW_CLASS}"
							>
								<div class="flex min-w-0 flex-1 items-start gap-2.5">
									<Checkbox
										checked={todo.status === 'DONE'}
										onCheckedChange={() => triggerToggle(todo)}
										class="mt-0.5"
									/>
									<div class="flex min-w-0 flex-1 flex-col gap-1">
										<div class="flex flex-wrap items-center gap-1.5">
											{#if todo.priority === 'HIGH'}
												<Flag
													class="size-3.5 shrink-0 text-amber-500"
													aria-label={m.todos_priority_high()}
												/>
											{:else if todo.priority === 'LOW'}
												<ArrowDown
													class="size-3.5 shrink-0 text-muted-foreground/60"
													aria-label={m.todos_priority_low()}
												/>
											{/if}
											<a
												href="/activities/{activityId}/todos/{todo.id}"
												class="text-sm font-medium hover:underline {todo.status === 'DONE'
													? 'text-muted-foreground line-through'
													: ''}"
											>
												{todo.title}
											</a>
											{#if isTrackingThis}
												<Badge
													variant="outline"
													class="h-5 gap-1 border-emerald-500/40 bg-emerald-500/10 px-1.5 text-xs text-emerald-700 dark:text-emerald-300"
												>
													<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
													{m.todos_tracking_now()}
												</Badge>
											{/if}
										</div>

										<div
											class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums"
										>
											{#if todo.estimatedMinutes}
												<span class="inline-flex items-center gap-1">
													<Clock class="size-3 opacity-75" />
													~{todo.estimatedMinutes}m
												</span>
											{/if}
											{#if todo.trackedSeconds > 0}
												<span class="font-medium text-foreground/85">
													{m.todos_tracked_duration({
														duration: formatDuration(todo.trackedSeconds)
													})}
												</span>
											{/if}
											{#if todo.plannedDate}
												<span class="inline-flex items-center gap-1">
													<Calendar class="size-3 opacity-75" />
													{todo.plannedDate}
													{#if todo.preferredTime}
														· {todo.preferredTime}
													{:else if todo.timeSlot !== 'FLEXIBLE'}
														· {TIME_SLOT_META[todo.timeSlot].label}
													{/if}
												</span>
											{/if}
											{#if todo.dueDate}
												{@const isOverdueDue =
													todo.status !== 'DONE' && todo.dueDate < todayLocalStr}
												<span
													class="inline-flex items-center gap-1 {isOverdueDue
														? 'font-medium text-destructive'
														: ''}"
												>
													{m.todos_due_short({ date: todo.dueDate })}
												</span>
											{/if}
											{#if todo.checklistItems.length > 0}
												{@const doneCount = todo.checklistItems.filter((c) => c.completed).length}
												<span class="inline-flex items-center gap-1">
													<ListChecks class="size-3 opacity-75" />
													{doneCount}/{todo.checklistItems.length}
												</span>
											{/if}
										</div>
									</div>
								</div>

								<div class="flex shrink-0 items-center gap-1">
									{#if todo.status !== 'DONE' && !isTrackingThis}
										<Button
											variant="outline"
											size="xs"
											disabled={timerFlow.busy}
											onclick={() => openTodoTimer(todo)}
										>
											<Play class="size-3" />
											{m.activities_start()}
										</Button>
									{/if}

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
												entries={buildTodoMenuEntries(todo, isTrackingThis, false)}
											/>
										</DropdownMenu.Content>
									</DropdownMenu.Root>
								</div>
							</div>
						{/snippet}
					</ContextMenu.Trigger>

					<ContextMenu.Content>
						<ActionMenuItems
							variant="context"
							entries={buildTodoMenuEntries(todo, isTrackingThis, true)}
						/>
					</ContextMenu.Content>
				</ContextMenu.Root>
			{/each}
		</div>
	{/if}
</section>

<DatePromptDialog
	open={postponeTarget !== null}
	title={m.todos_reschedule_title({ title: postponeTarget?.title ?? '' })}
	description={m.todos_reschedule_desc()}
	label={m.session_wrap_planned_date()}
	bind:value={postponeDate}
	onSubmit={() => {
		if (postponeTarget && postponeDate) {
			return rescheduleTodoTo(postponeTarget, postponeDate, false);
		}
	}}
	onClose={() => (postponeTarget = null)}
/>

<AlertDialog.Root
	open={deletingTodo !== null}
	onOpenChange={(v) => {
		if (!v) deletingTodo = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.todos_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.todos_delete_confirm_desc({ activity: activityName })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action="?/deleteTodo"
				use:enhance={() => {
					return async ({ result, update }) => {
						deletingTodo = null;
						if (result.type === 'success') toast(m.todos_deleted_toast());
						await update();
					};
				}}
			>
				<input type="hidden" name="todoId" value={deletingTodo?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
