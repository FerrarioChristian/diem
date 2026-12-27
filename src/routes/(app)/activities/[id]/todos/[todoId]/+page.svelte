<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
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
	import * as Card from '#lib/components/ui/card/index.js';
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
	import ActionMenuItems, {
		type ActionMenuInput
	} from '#lib/components/shared/ActionMenuItems.svelte';
	import DatePicker from '#lib/components/shared/DatePicker.svelte';
	import DatePromptDialog from '#lib/components/shared/DatePromptDialog.svelte';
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
	import { formatLocalizedDateTime, getIntlLocale } from '#lib/utils/i18n.js';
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

	function formatTimeOnly(iso: string): string {
		return new Intl.DateTimeFormat(getIntlLocale(), {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(new Date(iso));
	}

	function isSameLocalDay(aIso: string, bIso: string): boolean {
		const a = new Date(aIso);
		const b = new Date(bIso);
		return (
			a.getFullYear() === b.getFullYear() &&
			a.getMonth() === b.getMonth() &&
			a.getDate() === b.getDate()
		);
	}

	function formatSessionSpan(startAt: string, endAt: string | null): string {
		const startLabel = formatDateTime(startAt);
		if (!endAt) return startLabel;
		return isSameLocalDay(startAt, endAt)
			? `${startLabel} – ${formatTimeOnly(endAt)}`
			: `${startLabel} – ${formatDateTime(endAt)}`;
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

	const headerMenuEntries = $derived.by<ActionMenuInput[]>(() => [
		{
			label: todo.status === 'DONE' ? m.todos_reopen_btn() : m.todos_mark_done(),
			icon: todo.status === 'DONE' ? RotateCcw : Check,
			iconClass: todo.status === 'DONE' ? '' : 'text-emerald-600',
			shortcut: 'today.complete',
			onSelect: () => void requestToggle()
		},
		...(todo.status !== 'DONE'
			? [
					{
						label: m.routines_postpone_tomorrow(),
						icon: CalendarArrowUp,
						shortcut: 'today.postponeTomorrow' as const,
						onSelect: () => void rescheduleTo(addDays(data.todayStr, 1), true)
					},
					{
						label: m.todos_postpone_date(),
						icon: CalendarDays,
						shortcut: 'today.postponeDate' as const,
						onSelect: () => {
							postponeUntilDate = todo.plannedDate ?? '';
							postponeDialogOpen = true;
						}
					}
				]
			: []),
		{ type: 'separator' },
		{
			label: m.common_delete(),
			icon: Trash2,
			variant: 'destructive',
			onSelect: () => (deleteOpen = true)
		}
	]);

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

<div class="flex flex-col gap-6">
	<header class="flex flex-col gap-3">
		<a
			href="/activities/{todo.activityId}"
			class="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
		>
			<ArrowLeft class="size-3.5" />
			{todo.activityName}
		</a>

		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="flex min-w-0 flex-1 items-start gap-3">
				<Checkbox
					checked={todo.status === 'DONE'}
					disabled={toggling}
					onCheckedChange={requestToggle}
					class="mt-1"
				/>
				<div class="flex min-w-0 flex-1 flex-col gap-1.5">
					<div class="flex flex-wrap items-center gap-2">
						<span class="size-2.5 shrink-0 rounded-full {focus.dotClass}" title={focus.label}
						></span>
						<h1
							class="text-2xl font-semibold tracking-tight {todo.status === 'DONE'
								? 'text-muted-foreground line-through'
								: ''}"
						>
							{todo.title}
						</h1>
						{#if todo.priority === 'HIGH'}
							<Flag class="size-3.5 shrink-0 text-amber-500" aria-label={m.todos_priority_high()} />
						{/if}
						{#if todo.status === 'DONE'}
							<Badge variant="secondary" class="h-5 px-1.5 text-xs font-normal">
								{m.todos_status_done()}
							</Badge>
						{/if}
					</div>

					<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
						<span>{focus.label}</span>
						{#if todo.categoryName}
							<span>{todo.categoryName}</span>
						{/if}
						{#if todo.priority !== 'NORMAL'}
							<span>{PRIORITY_LABELS[todo.priority]}</span>
						{/if}
						{#if todo.dueDate}
							{@const isDueOverdue = todo.status !== 'DONE' && todo.dueDate < data.todayStr}
							<span class="tabular-nums {isDueOverdue ? 'font-medium text-destructive' : ''}">
								{m.todos_due_short({ date: todo.dueDate })}
							</span>
						{/if}
					</div>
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
						<ActionMenuItems variant="dropdown" entries={headerMenuEntries} />
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</header>

	<div class="grid items-start gap-6 lg:grid-cols-12">
		<Card.Root class="lg:col-span-8">
			<Card.Content>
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
					class="flex flex-col gap-5"
				>
					<input type="hidden" name="timeSlot" value={timeSlot} />
					<input type="hidden" name="priority" value={priority} />
					<input
						type="hidden"
						name="focusLevelOverride"
						value={focusLevelOverride === '__inherit__' ? '' : focusLevelOverride}
					/>

					<div class="flex flex-col gap-1.5">
						<Label for="td-title">{m.common_title()}</Label>
						<Input id="td-title" name="title" required maxlength={180} bind:value={title} />
					</div>

					<div class="flex flex-col gap-1.5">
						<Label for="td-notes">{m.common_notes()}</Label>
						<Textarea
							id="td-notes"
							name="notes"
							rows={5}
							maxlength={1000}
							bind:value={notes}
							placeholder={m.todos_notes_placeholder()}
						/>
					</div>

					<div class="grid gap-4 pt-1 sm:grid-cols-3">
						<div class="flex flex-col gap-1.5">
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

						<div class="flex flex-col gap-1.5">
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

						<div class="flex flex-col gap-1.5">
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
						<div class="flex flex-col gap-1.5">
							<Label for="td-date">{m.session_wrap_planned_date()}</Label>
							<DatePicker
								id="td-date"
								name="plannedDate"
								bind:value={plannedDate}
								placeholder={m.common_pick_date()}
								class="w-full"
							/>
						</div>

						<div class="flex flex-col gap-1.5">
							<Label for="td-due">{m.todos_due_date_label()}</Label>
							<DatePicker
								id="td-due"
								name="dueDate"
								bind:value={dueDate}
								placeholder={m.common_pick_date()}
								class="w-full"
							/>
						</div>

						<div class="flex flex-col gap-1.5">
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

						<div class="flex flex-col gap-1.5">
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

					<div class="flex justify-end pt-2">
						<Button type="submit" size="sm" disabled={saving}>
							<Save class="size-3.5" />
							{m.common_save()}
						</Button>
					</div>
				</form>
			</Card.Content>
		</Card.Root>

		<div class="flex flex-col gap-4 lg:col-span-4">
			<Card.Root>
				<Card.Header class="pb-2">
					<Card.Title class="text-sm font-semibold">{m.todos_time_progress()}</Card.Title>
				</Card.Header>
				<Card.Content class="flex flex-col gap-2.5">
					<div class="flex items-baseline justify-between gap-2 tabular-nums">
						<p class="text-2xl font-semibold tracking-tight">
							{formatDuration(todo.trackedSeconds)}
						</p>
						{#if todo.estimatedMinutes}
							<span class="text-xs text-muted-foreground">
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
					<p class="text-xs text-muted-foreground tabular-nums">
						{sessions.length === 1
							? m.todos_sessions_linked_one()
							: m.todos_sessions_linked_many({ count: String(sessions.length) })}
					</p>
					<div class="flex flex-col gap-1 pt-2 text-xs text-muted-foreground">
						<div class="flex items-center justify-between gap-2">
							<span>{m.todos_meta_created()}</span>
							<span class="tabular-nums">{formatDateTime(todo.createdAt)}</span>
						</div>
						{#if todo.completedAt}
							<div class="flex items-center justify-between gap-2">
								<span>{m.todos_meta_completed()}</span>
								<span class="tabular-nums">{formatDateTime(todo.completedAt)}</span>
							</div>
						{/if}
					</div>
				</Card.Content>
			</Card.Root>

			<Card.Root>
				<Card.Header class="flex flex-row items-center justify-between pb-2">
					<Card.Title class="text-sm font-semibold">{m.routines_checklist()}</Card.Title>
					{#if todo.checklistItems.length > 0}
						<span class="text-xs text-muted-foreground tabular-nums">
							{todo.checklistItems.filter((c) => c.completed).length}/{todo.checklistItems.length}
						</span>
					{/if}
				</Card.Header>
				<Card.Content class="flex flex-col gap-3">
					{#if todo.checklistItems.length > 0}
						<div class="flex flex-col gap-1.5">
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
				</Card.Content>
			</Card.Root>
		</div>
	</div>

	<section class="flex flex-col gap-3">
		<div class="flex items-center gap-2">
			<h2 class="text-base font-semibold tracking-tight">{m.todos_linked_sessions_title()}</h2>
			{#if sessions.length > 0}
				<span class="text-xs text-muted-foreground tabular-nums">{sessions.length}</span>
			{/if}
		</div>
		{#if sessions.length === 0}
			<div class="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
				{m.todos_linked_sessions_empty()}
			</div>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.activity_details_col_session()}</Table.Head>
						<Table.Head class="text-right">{m.activity_details_duration()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each sessions as s (s.id)}
						<Table.Row>
							<Table.Cell class="py-3">
								<div class="flex flex-col gap-0.5">
									<div class="flex flex-wrap items-center gap-2">
										<span class="text-sm tabular-nums">
											{formatSessionSpan(s.startAt, s.endAt)}
										</span>
										{#if !s.endAt}
											<Badge
												variant="outline"
												class="h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-xs text-emerald-700 dark:text-emerald-300"
											>
												<span class="size-1.5 animate-pulse rounded-full bg-emerald-500"></span>
												{m.activity_details_running()}
											</Badge>
										{/if}
									</div>
									{#if s.notes}
										<span class="line-clamp-1 max-w-lg text-xs text-muted-foreground">
											{s.notes}
										</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="py-3 text-right text-sm font-medium tabular-nums">
								{formatDuration(s.durationSeconds)}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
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
