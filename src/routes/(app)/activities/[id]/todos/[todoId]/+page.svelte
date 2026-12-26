<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import Check from '@lucide/svelte/icons/check';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import MoreHorizontal from '@lucide/svelte/icons/more-horizontal';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Save from '@lucide/svelte/icons/save';
	import Flag from '@lucide/svelte/icons/flag';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import DatePicker from '#lib/components/shared/DatePicker.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import {
		FOCUS_LEVELS,
		FOCUS_LEVEL_META,
		TIME_SLOTS,
		TIME_SLOT_META,
		getFocusMeta,
		type TimeSlot
	} from '#lib/ui/focus.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import { addDays } from '#lib/utils/date.js';
	import { formatLocalizedDateTime } from '#lib/utils/i18n.js';
	import { postJson, toastWithUndo } from '#lib/client/toast.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import type { TodoPriority } from '#lib/server/db/schema.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let todo = $derived(data.detail.todo);
	let sessions = $derived(data.detail.sessions);
	let isTrackingNow = $derived(data.detail.isTrackingNow);

	let title = $state('');
	let notes = $state('');
	let priority = $state<TodoPriority>('NORMAL');
	let estimatedMinutes = $state('');
	let plannedDate = $state('');
	let dueDate = $state('');
	let timeSlot = $state<TimeSlot>('FLEXIBLE');
	let preferredTime = $state('');
	let focusLevelOverride = $state<string>('__inherit__');
	let newStepLabel = $state('');
	let checklistBusy = $state(false);

	const PRIORITY_LABELS = $derived<Record<TodoPriority, string>>({
		LOW: m.todos_priority_low(),
		NORMAL: m.todos_priority_normal(),
		HIGH: m.todos_priority_high()
	});

	let lastSyncedKey = '';
	$effect(() => {
		const nextKey = JSON.stringify([
			todo.id,
			todo.title,
			todo.notes ?? '',
			todo.priority,
			todo.estimatedMinutes ?? null,
			todo.plannedDate ?? '',
			todo.dueDate ?? '',
			todo.timeSlot,
			todo.preferredTime ?? '',
			todo.focusLevelOverride ?? '__inherit__'
		]);
		if (nextKey === lastSyncedKey) return;
		lastSyncedKey = nextKey;
		title = todo.title;
		notes = todo.notes ?? '';
		priority = todo.priority;
		estimatedMinutes = todo.estimatedMinutes ? String(todo.estimatedMinutes) : '';
		plannedDate = todo.plannedDate ?? '';
		dueDate = todo.dueDate ?? '';
		timeSlot = todo.timeSlot;
		preferredTime = todo.preferredTime ?? '';
		focusLevelOverride = todo.focusLevelOverride ?? '__inherit__';
	});

	async function handleAddStep() {
		const label = newStepLabel.trim();
		if (!label || checklistBusy) return;
		checklistBusy = true;
		try {
			const ok = await postJson(`/api/todos/${todo.id}/checklist`, { action: 'add', label });
			if (ok) {
				newStepLabel = '';
				await invalidateAll();
			} else {
				toast.error(m.todos_update_error());
			}
		} finally {
			checklistBusy = false;
		}
	}

	async function handleToggleStep(itemId: string, completed: boolean) {
		if (checklistBusy) return;
		checklistBusy = true;
		try {
			const ok = await postJson(`/api/todos/${todo.id}/checklist`, {
				action: 'toggle',
				itemId,
				completed
			});
			if (ok) {
				await invalidateAll();
			} else {
				toast.error(m.todos_update_error());
			}
		} finally {
			checklistBusy = false;
		}
	}

	async function handleRemoveStep(itemId: string) {
		if (checklistBusy) return;
		checklistBusy = true;
		try {
			const ok = await postJson(`/api/todos/${todo.id}/checklist`, {
				action: 'remove',
				itemId
			});
			if (ok) {
				await invalidateAll();
			} else {
				toast.error(m.todos_update_error());
			}
		} finally {
			checklistBusy = false;
		}
	}

	let saving = $state(false);
	let deleteOpen = $state(false);
	let postponeDialogOpen = $state(false);
	let postponeUntilDate = $state('');

	async function rescheduleTo(targetDate: string, isTomorrow = false) {
		const prevDate = todo.plannedDate;
		const ok = await postJson(`/api/todos/${todo.id}/reschedule`, { plannedDate: targetDate });
		if (ok) {
			postponeDialogOpen = false;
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

	let focus = $derived(getFocusMeta(todo.focusLevel));
	let inheritedMeta = $derived(getFocusMeta(todo.activityFocusLevel));

	let focusSelectLabel = $derived(
		focusLevelOverride === '__inherit__'
			? m.todos_focus_inherit({ level: inheritedMeta.label })
			: getFocusMeta(focusLevelOverride).label
	);

	let progressPercent = $derived.by(() => {
		if (!todo.estimatedMinutes || todo.estimatedMinutes <= 0) return 0;
		return Math.min(100, Math.round((todo.trackedSeconds / (todo.estimatedMinutes * 60)) * 100));
	});

	function formatDateTime(iso: string): string {
		return formatLocalizedDateTime(iso);
	}

	let toggling = $state(false);

	async function requestToggle() {
		if (toggling) return;
		toggling = true;
		const wasDone = todo.status === 'DONE';
		const todoId = todo.id;
		const todoTitle = todo.title;
		try {
			const ok = await postJson(`/api/todos/${todoId}/toggle`);
			if (ok) {
				await invalidateAll();
				toastWithUndo(
					wasDone
						? m.todos_reopened_toast({ title: todoTitle })
						: m.todos_completed_toast({ title: todoTitle }),
					() => postJson(`/api/todos/${todoId}/toggle`),
					{
						undoSuccessMessage: wasDone
							? m.todos_marked_done_again_toast({ title: todoTitle })
							: m.todos_reopened_toast({ title: todoTitle })
					}
				);
			} else {
				toast.error(m.todos_update_error());
			}
		} finally {
			toggling = false;
		}
	}

	useShortcuts({
		'today.complete': requestToggle,
		'workspace.timer': {
			run: () => {
				const running = timerFlow.activeSessions.find((s) => s.activityId === todo.activityId);
				if (running && isTrackingNow) {
					timerDialog.openForActiveSession(running);
				} else {
					timerDialog.openForActivity({
						activityId: todo.activityId,
						title: todo.activityName,
						focusLevel: todo.focusLevel,
						preselectedTodoId: todo.id,
						defaultMinutes: todo.estimatedMinutes ?? 25
					});
				}
			},
			when: () => isTrackingNow || todo.status !== 'DONE'
		},
		'today.postponeTomorrow': {
			run: () => void rescheduleTo(addDays(data.todayStr, 1), true),
			when: () => todo.status !== 'DONE'
		},
		'today.postponeDate': {
			run: () => {
				postponeUntilDate = todo.plannedDate ?? '';
				postponeDialogOpen = true;
			},
			when: () => todo.status !== 'DONE'
		}
	});
</script>

<svelte:head>
	<title>{todo.title} · {todo.activityName} · {m.app_name()}</title>
</svelte:head>

<div class="space-y-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="flex min-w-0 flex-1 items-start gap-3">
			<Checkbox
				checked={todo.status === 'DONE'}
				disabled={toggling}
				onCheckedChange={requestToggle}
				class="mt-1.5"
			/>
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<h1
						class="text-2xl font-semibold tracking-tight {todo.status === 'DONE'
							? 'text-muted-foreground line-through'
							: ''}"
					>
						{todo.title}
					</h1>
					<Badge variant="outline" class="gap-1.5 font-normal {focus.badgeClass}">
						<span class="size-1.5 rounded-full {focus.dotClass}"></span>
						{focus.label}
					</Badge>
					{#if todo.priority === 'HIGH'}
						<Badge
							variant="outline"
							class="gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-700 dark:text-amber-300"
						>
							<Flag class="size-3" />
							{m.todos_priority_high()}
						</Badge>
					{:else if todo.priority === 'LOW'}
						<Badge variant="outline" class="font-normal text-muted-foreground">
							{m.todos_priority_low()}
						</Badge>
					{/if}
					{#if todo.dueDate}
						{@const isDueOverdue = todo.status !== 'DONE' && todo.dueDate < data.todayStr}
						<Badge
							variant={isDueOverdue ? 'destructive' : 'outline'}
							class="font-mono font-normal tabular-nums"
						>
							{m.todos_due_short({ date: todo.dueDate })}
						</Badge>
					{/if}
					{#if todo.status === 'DONE'}
						<Badge variant="secondary">{m.todos_status_done()}</Badge>
					{/if}
				</div>
				<p class="text-sm text-muted-foreground">
					{m.todos_part_of()}
					<a
						href="/activities/{todo.activityId}"
						class="font-medium text-foreground hover:underline"
					>
						{todo.activityName}
					</a>
					{#if todo.categoryName}
						· {todo.categoryName}
					{/if}
				</p>
			</div>
		</div>

		<div class="flex shrink-0 items-center gap-2">
			{#if isTrackingNow}
				<Button
					variant="destructive"
					size="sm"
					disabled={timerFlow.busy}
					onclick={() => timerFlow.requestStopByActivityId(todo.activityId, todo.activityName)}
				>
					<Square class="size-3.5 fill-current" />
					{m.activities_stop()}
				</Button>
			{:else if todo.status !== 'DONE'}
				<Button
					size="sm"
					disabled={timerFlow.busy}
					onclick={() =>
						timerDialog.openForActivity({
							activityId: todo.activityId,
							title: todo.activityName,
							focusLevel: todo.focusLevel,
							preselectedTodoId: todo.id,
							defaultMinutes: todo.estimatedMinutes ?? 25
						})}
				>
					<Play class="size-3.5" />
					{m.routines_timer()}
				</Button>
			{/if}

			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="outline" size="icon-sm" aria-label={m.common_actions()}>
							<MoreHorizontal class="size-4" />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end">
					<DropdownMenu.Item onclick={() => void requestToggle()}>
						{#if todo.status === 'DONE'}
							<RotateCcw class="size-4" />
							{m.todos_reopen_btn()}
						{:else}
							<Check class="size-4 text-emerald-600" />
							{m.todos_mark_done()}
						{/if}
						<DropdownMenu.Shortcut>
							<ShortcutHint id="today.complete" variant="menu" />
						</DropdownMenu.Shortcut>
					</DropdownMenu.Item>
					{#if todo.status !== 'DONE'}
						<DropdownMenu.Item onclick={() => rescheduleTo(addDays(data.todayStr, 1), true)}>
							<CalendarArrowUp class="size-4" />
							{m.routines_postpone_tomorrow()}
							<DropdownMenu.Shortcut>
								<ShortcutHint id="today.postponeTomorrow" variant="menu" />
							</DropdownMenu.Shortcut>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							onclick={() => {
								postponeUntilDate = todo.plannedDate ?? '';
								postponeDialogOpen = true;
							}}
						>
							<CalendarDays class="size-4" />
							{m.todos_postpone_date()}
							<DropdownMenu.Shortcut>
								<ShortcutHint id="today.postponeDate" variant="menu" />
							</DropdownMenu.Shortcut>
						</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Separator />
					<DropdownMenu.Item variant="destructive" onclick={() => (deleteOpen = true)}>
						<Trash2 class="size-4" />
						{m.common_delete()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	</div>

	<div class="grid items-start gap-8 lg:grid-cols-12">
		<!-- Left: Clean elevated editor surface -->
		<form
			method="POST"
			action="?/update"
			use:enhance={() => {
				saving = true;
				return async ({ result, update }) => {
					saving = false;
					if (result.type === 'success') {
						toast(m.todos_saved_toast());
					} else if (result.type === 'failure') {
						toast.error(String(result.data?.error ?? m.todos_save_error()));
					}
					await update({ reset: false });
				};
			}}
			class="space-y-5 rounded-2xl border bg-card/30 p-5 sm:p-6 lg:col-span-8"
		>
			<input type="hidden" name="timeSlot" value={timeSlot} />
			<input type="hidden" name="priority" value={priority} />
			<input
				type="hidden"
				name="focusLevelOverride"
				value={focusLevelOverride === '__inherit__' ? '' : focusLevelOverride}
			/>

			<div class="space-y-1.5">
				<Label for="td-title">{m.common_title()}</Label>
				<Input id="td-title" name="title" required maxlength={180} bind:value={title} />
			</div>

			<div class="space-y-1.5">
				<Label for="td-notes">{m.common_notes()}</Label>
				<Textarea
					id="td-notes"
					name="notes"
					rows={6}
					maxlength={1000}
					bind:value={notes}
					placeholder={m.todos_notes_placeholder()}
				/>
			</div>

			<Separator class="my-1" />

			<div class="grid gap-4 sm:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="td-est">{m.todos_estimated_minutes_label()}</Label>
					<Input
						id="td-est"
						name="estimatedMinutes"
						type="number"
						min={1}
						max={720}
						placeholder={m.todos_estimated_placeholder()}
						bind:value={estimatedMinutes}
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="td-priority">{m.todos_priority_label()}</Label>
					<Select.Root type="single" bind:value={priority}>
						<Select.Trigger id="td-priority" class="w-full">
							<span data-slot="select-value">{PRIORITY_LABELS[priority]}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="HIGH" label={m.todos_priority_high()} />
								<Select.Item value="NORMAL" label={m.todos_priority_normal()} />
								<Select.Item value="LOW" label={m.todos_priority_low()} />
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				<div class="space-y-1.5">
					<Label for="td-focus">{m.focus_level()}</Label>
					<Select.Root type="single" bind:value={focusLevelOverride}>
						<Select.Trigger id="td-focus" class="w-full">
							<span data-slot="select-value">{focusSelectLabel}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item
									value="__inherit__"
									label={m.todos_focus_inherit({ level: inheritedMeta.label })}
								/>
								{#each FOCUS_LEVELS as lvl (lvl)}
									<Select.Item value={lvl} label={FOCUS_LEVEL_META[lvl].label}>
										<span class="flex items-center gap-2">
											<span class="size-2 rounded-full {FOCUS_LEVEL_META[lvl].dotClass}"></span>
											{FOCUS_LEVEL_META[lvl].label}
										</span>
									</Select.Item>
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>
			</div>

			<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<div class="space-y-1.5">
					<Label for="td-date">{m.session_wrap_planned_date()}</Label>
					<DatePicker
						id="td-date"
						name="plannedDate"
						bind:value={plannedDate}
						placeholder={m.common_pick_date()}
						class="w-full"
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="td-due">{m.todos_due_date_label()}</Label>
					<DatePicker
						id="td-due"
						name="dueDate"
						bind:value={dueDate}
						placeholder={m.common_pick_date()}
						class="w-full"
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="td-slot">{m.time_slot()}</Label>
					<Select.Root type="single" bind:value={timeSlot}>
						<Select.Trigger id="td-slot" class="w-full">
							<span data-slot="select-value">{TIME_SLOT_META[timeSlot].label}</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each TIME_SLOTS as slot (slot)}
									<Select.Item value={slot} label={TIME_SLOT_META[slot].label} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>

				<div class="space-y-1.5">
					<Label for="td-time">{m.preferred_time()}</Label>
					<TimePicker
						id="td-time"
						name="preferredTime"
						bind:value={preferredTime}
						placeholder={m.common_optional()}
						class="w-full"
					/>
				</div>
			</div>

			<div class="flex justify-end border-t border-border/50 pt-4">
				<Button type="submit" disabled={saving}>
					<Save class="size-4" />
					{m.common_save()}
				</Button>
			</div>
		</form>

		<!-- Right: Tracked time progress & metadata panel -->
		<aside class="space-y-5 rounded-2xl border bg-card/40 p-5 lg:col-span-4">
			<div class="space-y-3">
				<h2 class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
					{m.todos_time_progress()}
				</h2>
				<div class="flex items-baseline justify-between gap-2">
					<p class="font-mono text-3xl font-semibold tracking-tight tabular-nums">
						{formatDuration(todo.trackedSeconds)}
					</p>
					{#if todo.estimatedMinutes}
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{m.todos_of_estimated({
								duration: formatDuration(todo.estimatedMinutes * 60),
								percent: String(progressPercent)
							})}
						</span>
					{/if}
				</div>
				{#if todo.estimatedMinutes}
					<Progress value={progressPercent} />
				{/if}
				<p class="text-xs text-muted-foreground">
					{sessions.length === 1
						? m.todos_sessions_linked_one()
						: m.todos_sessions_linked_many({ count: String(sessions.length) })}
				</p>
			</div>

			<Separator />

			<div class="space-y-3">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
						{m.routines_checklist()}
					</h2>
					{#if todo.checklistItems.length > 0}
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{todo.checklistItems.filter((c) => c.completed).length}/{todo.checklistItems.length}
						</span>
					{/if}
				</div>

				{#if todo.checklistItems.length > 0}
					<div class="space-y-1.5">
						{#each todo.checklistItems as step (step.id)}
							<div class="group flex items-center justify-between gap-2 text-sm">
								<label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
									<Checkbox
										checked={step.completed}
										disabled={checklistBusy}
										onCheckedChange={(v) => void handleToggleStep(step.id, Boolean(v))}
									/>
									<span
										class="truncate {step.completed ? 'text-muted-foreground line-through' : ''}"
									>
										{step.label}
									</span>
								</label>
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									disabled={checklistBusy}
									class="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive"
									onclick={() => void handleRemoveStep(step.id)}
									aria-label={m.common_delete()}
								>
									<X class="size-3" />
								</Button>
							</div>
						{/each}
					</div>
				{/if}

				<div class="flex items-center gap-1.5">
					<Input
						bind:value={newStepLabel}
						maxlength={160}
						placeholder={m.todos_checklist_placeholder()}
						class="h-8 text-xs"
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void handleAddStep();
							}
						}}
					/>
					<Button
						type="button"
						variant="outline"
						size="icon-sm"
						disabled={checklistBusy || !newStepLabel.trim()}
						onclick={() => void handleAddStep()}
						aria-label={m.common_add()}
					>
						<Plus class="size-3.5" />
					</Button>
				</div>
			</div>

			<Separator />

			<div class="space-y-2.5 text-xs text-muted-foreground">
				<div class="flex items-center justify-between gap-2">
					<span>{m.todos_meta_created()}</span>
					<span class="font-mono tabular-nums">{formatDateTime(todo.createdAt)}</span>
				</div>
				{#if todo.completedAt}
					<div class="flex items-center justify-between gap-2">
						<span>{m.todos_meta_completed()}</span>
						<span class="font-mono tabular-nums">{formatDateTime(todo.completedAt)}</span>
					</div>
				{/if}
			</div>
		</aside>
	</div>

	<section class="space-y-3">
		<h2 class="text-base font-semibold tracking-tight">{m.todos_linked_sessions_title()}</h2>
		{#if sessions.length === 0}
			<p class="py-8 text-center text-sm text-muted-foreground">
				{m.todos_linked_sessions_empty()}
			</p>
		{:else}
			<div>
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>{m.todos_col_start()}</Table.Head>
							<Table.Head>{m.todos_col_end()}</Table.Head>
							<Table.Head>{m.activity_details_duration()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.common_notes()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each sessions as s (s.id)}
							<Table.Row>
								<Table.Cell class="font-mono tabular-nums">{formatDateTime(s.startAt)}</Table.Cell>
								<Table.Cell class="font-mono tabular-nums">
									{s.endAt ? formatDateTime(s.endAt) : m.activity_details_running()}
								</Table.Cell>
								<Table.Cell class="font-mono font-medium tabular-nums">
									{formatDuration(s.durationSeconds)}
								</Table.Cell>
								<Table.Cell class="hidden max-w-80 truncate text-muted-foreground sm:table-cell">
									{s.notes ?? '—'}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</section>
</div>

<DatePromptDialog
	open={postponeDialogOpen}
	title={m.todos_reschedule_title({ title: todo.title })}
	description={m.todos_reschedule_desc()}
	label={m.session_wrap_planned_date()}
	bind:value={postponeUntilDate}
	onSubmit={() => rescheduleTo(postponeUntilDate, false)}
	onClose={() => (postponeDialogOpen = false)}
/>

<AlertDialog.Root bind:open={deleteOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.todos_delete_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.todos_delete_confirm_desc({ activity: todo.activityName })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form method="POST" action="?/delete">
				<AlertDialog.Action type="submit" variant="destructive">
					{m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
