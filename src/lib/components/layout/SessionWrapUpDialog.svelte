<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';
	import Square from '@lucide/svelte/icons/square';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import DatePicker from '#lib/components/shared/DatePicker.svelte';
	import { isTimerForgotten, toEpochMs } from '#lib/domain/timer.js';
	import { isMacPlatform } from '#lib/shortcuts/format.js';
	import { focusInputAfterOpen, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import { formatClock } from '#lib/utils/duration.js';
	import { getIntlLocale } from '#lib/utils/i18n.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';
	import { ParaglideMessage } from '@inlang/paraglide-js-svelte';

	const DURATION_PRESETS = [15, 30, 60, 90, 120];
	const QUALITY_OPTIONS: Array<{ value: 1 | 2 | 3; label: () => string; dotClass: string }> = [
		{ value: 1, label: m.session_quality_distracted, dotClass: 'bg-amber-500' },
		{ value: 2, label: m.session_quality_steady, dotClass: 'bg-sky-500' },
		{ value: 3, label: m.session_quality_deep, dotClass: 'bg-emerald-500' }
	];

	let notes = $state('');
	let focusQuality = $state<1 | 2 | 3 | null>(null);
	const completedTodoIds = new SvelteSet<string>();
	let markPlanItemDone = $state(false);
	let nextTodoTitle = $state('');
	let nextTodoPlannedDate = $state('');
	let nextTodoEstimatedMinutes = $state('');
	let adjustDuration = $state(false);
	let adjustedMinutes = $state(60);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
	let notesEl = $state<HTMLTextAreaElement | null>(null);
	let modSymbol = $derived(typeof document !== 'undefined' && isMacPlatform() ? '⌘↵' : 'Ctrl↵');

	let elapsedSeconds = $derived(
		timerFlow.wrapUpDialogOpen && timerFlow.stoppingSession
			? timerFlow.getSessionSnapshot(timerFlow.stoppingSession, liveClock.nowMs).elapsedSeconds
			: 0
	);

	let isForgotten = $derived(isTimerForgotten(elapsedSeconds));
	let canOverrideSegment = $derived(Boolean(timerFlow.stoppingSession?.segmentStartedAt));

	let calculatedEndPreview = $derived.by(() => {
		const segStartMs = toEpochMs(timerFlow.stoppingSession?.segmentStartedAt);
		if (segStartMs === null || !adjustDuration) return null;
		const safeMins = Math.max(1, Math.min(720, Math.round(Number(adjustedMinutes) || 1)));
		const targetMs = Math.min(Date.now(), segStartMs + safeMins * 60_000);
		return new Date(targetMs).toLocaleTimeString(getIntlLocale(), {
			hour: '2-digit',
			minute: '2-digit'
		});
	});

	let wasOpen = false;
	$effect(() => {
		if (timerFlow.wrapUpDialogOpen && !wasOpen) {
			notes = '';
			focusQuality = null;
			completedTodoIds.clear();
			markPlanItemDone = false;
			nextTodoTitle = '';
			nextTodoPlannedDate = '';
			nextTodoEstimatedMinutes = '';
			const sess = timerFlow.stoppingSession;
			const snap = sess ? timerFlow.getSessionSnapshot(sess, Date.now()) : null;
			const forgotten = snap ? isTimerForgotten(snap.elapsedSeconds) : false;
			adjustDuration = Boolean(
				sess?.segmentStartedAt && (timerFlow.adjustDurationMode || forgotten)
			);
			adjustedMinutes = sess?.pomodoroDurationMinutes ?? 60;
		}
		wasOpen = timerFlow.wrapUpDialogOpen;
	});

	let openTodos = $derived(timerFlow.stoppingSession?.openTodos ?? []);

	function toggleTodoCompletion(todoId: string, checked: boolean) {
		if (checked) {
			completedTodoIds.add(todoId);
		} else {
			completedTodoIds.delete(todoId);
		}
	}

	function buildOverrideEndAt(): string | null {
		if (!adjustDuration || !timerFlow.stoppingSession?.segmentStartedAt) return null;
		const segStartMs = toEpochMs(timerFlow.stoppingSession.segmentStartedAt);
		if (segStartMs === null) return null;
		const safeMins = Math.max(1, Math.min(720, Math.round(Number(adjustedMinutes) || 1)));
		const targetMs = Math.min(Date.now(), segStartMs + safeMins * 60_000);
		return new Date(targetMs).toISOString();
	}

	async function submitStop(opts?: Parameters<typeof timerFlow.confirmStop>[0]) {
		const sess = timerFlow.stoppingSession;
		const ok = await timerFlow.confirmStop(opts);
		if (ok && sess) {
			timerDialog.clearPomodoroForSession(sess);
		}
	}

	function handleSave(e: SubmitEvent) {
		e.preventDefault();
		const rawEst = String(nextTodoEstimatedMinutes ?? '').trim();
		const est = rawEst ? Number(rawEst) : null;
		const selectedIds = [...completedTodoIds];
		const focusedTodoId = timerFlow.stoppingSession?.todoId ?? null;
		const overrideEndAt = buildOverrideEndAt();
		void submitStop({
			notes: notes.trim() || null,
			focusQuality,
			markTodoDone: Boolean(focusedTodoId && completedTodoIds.has(focusedTodoId)),
			completedTodoIds: selectedIds,
			markPlanItemDone,
			nextTodoTitle: nextTodoTitle.trim() || null,
			nextTodoPlannedDate: nextTodoPlannedDate.trim() || null,
			nextTodoEstimatedMinutes: est && Number.isFinite(est) && est > 0 ? est : null,
			...(overrideEndAt ? { overrideEndAt } : {})
		});
	}
</script>

<Dialog.Root bind:open={timerFlow.wrapUpDialogOpen}>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			focusInputAfterOpen(() => notesEl);
		}}
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="sm:max-w-lg"
	>
		{#if timerFlow.stoppingSession}
			<Dialog.Header class="min-w-0">
				<div class="flex min-w-0 items-center justify-between gap-2 pr-6">
					<Dialog.Title>{m.session_wrap_title()}</Dialog.Title>
					<Badge
						variant="secondary"
						class="shrink-0 font-mono tabular-nums {isForgotten
							? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
							: ''}"
					>
						{formatClock(elapsedSeconds)}
					</Badge>
				</div>
				<Dialog.Description class="min-w-0 break-words">
					{timerFlow.stoppingSession.activityName}
					{#if timerFlow.stoppingSession.todoTitle}
						· {timerFlow.stoppingSession.todoTitle}
					{/if}
				</Dialog.Description>
			</Dialog.Header>

			<form bind:this={formEl} onsubmit={handleSave} class="min-w-0 space-y-4 pt-1">
				{#if (isForgotten || adjustDuration) && canOverrideSegment}
					<div
						class="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
					>
						<div class="flex items-start gap-2">
							<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
							<div class="min-w-0 flex-1 space-y-1">
								<p class="font-medium text-amber-900 dark:text-amber-200">
									{m.timer_forgotten_title()}
								</p>
								<p class="text-xs text-amber-800/80 dark:text-amber-300/80">
									{m.timer_forgotten_wrap_hint()}
								</p>
							</div>
						</div>

						<label class="flex cursor-pointer items-center gap-2 text-xs font-medium">
							<Checkbox
								checked={adjustDuration}
								onCheckedChange={(v) => (adjustDuration = Boolean(v))}
							/>
							<span>{m.timer_forgotten_adjust_checkbox()}</span>
						</label>

						{#if adjustDuration}
							<div class="space-y-2 pt-0.5">
								<div class="flex flex-wrap items-center gap-1.5">
									{#each DURATION_PRESETS as mins (mins)}
										<Button
											type="button"
											size="xs"
											variant={adjustedMinutes === mins ? 'default' : 'outline'}
											onclick={() => (adjustedMinutes = mins)}
										>
											{mins}m
										</Button>
									{/each}
								</div>
								<div class="flex items-center gap-2">
									<Label for="wrap-override-mins" class="shrink-0 text-xs">
										{m.timer_forgotten_actual_minutes()}
									</Label>
									<Input
										id="wrap-override-mins"
										type="number"
										min={1}
										max={720}
										bind:value={adjustedMinutes}
										class="h-8 w-24 tabular-nums"
									/>
									{#if calculatedEndPreview}
										<span class="text-xs text-muted-foreground tabular-nums">
											{m.timer_forgotten_end_preview({ time: calculatedEndPreview })}
										</span>
									{/if}
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label>{m.session_quality_label()} ({m.common_optional()})</Label>
					<div class="grid grid-cols-3 gap-1.5">
						{#each QUALITY_OPTIONS as opt (opt.value)}
							{@const selected = focusQuality === opt.value}
							<Button
								type="button"
								size="sm"
								variant={selected ? 'default' : 'outline'}
								class="justify-center gap-1.5"
								onclick={() => (focusQuality = selected ? null : opt.value)}
							>
								<span
									class="size-1.5 shrink-0 rounded-full {selected
										? 'bg-primary-foreground'
										: opt.dotClass}"
								></span>
								<span class="truncate">{opt.label()}</span>
							</Button>
						{/each}
					</div>
				</div>

				<div class="space-y-1.5">
					<Label for="wrap-notes">{m.session_wrap_notes_label()}</Label>
					<Textarea
						bind:ref={notesEl}
						id="wrap-notes"
						rows={2}
						maxlength={1000}
						bind:value={notes}
						placeholder={m.session_wrap_notes_placeholder()}
					/>
				</div>

				{#if openTodos.length > 0}
					<div class="min-w-0 space-y-2 rounded-xl border bg-muted/20 p-3">
						<div class="flex items-center justify-between gap-2">
							<Label class="text-xs font-medium text-muted-foreground">
								{m.session_wrap_mark_todos_label()}
							</Label>
							{#if completedTodoIds.size > 0}
								<Badge variant="secondary" class="shrink-0 tabular-nums">
									{m.session_wrap_selected_count({ count: String(completedTodoIds.size) })}
								</Badge>
							{/if}
						</div>
						<div class="max-h-40 min-w-0 space-y-1.5 overflow-y-auto pr-1">
							{#each openTodos as t (t.id)}
								{@const isChecked = completedTodoIds.has(t.id)}
								<label
									class="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted/40"
								>
									<Checkbox
										checked={isChecked}
										onCheckedChange={(v) => toggleTodoCompletion(t.id, Boolean(v))}
									/>
									<span
										class="min-w-0 flex-1 truncate {isChecked ? 'line-through opacity-70' : ''}"
									>
										{t.title}
									</span>
									{#if t.id === timerFlow.stoppingSession.todoId}
										<Badge variant="outline" class="shrink-0 text-xs font-normal">
											{m.session_wrap_current()}
										</Badge>
									{/if}
								</label>
							{/each}
						</div>
					</div>
				{/if}

				{#if timerFlow.stoppingSession.planItemId}
					<label
						class="flex cursor-pointer items-center gap-2.5 rounded-xl border bg-muted/25 px-3 py-2.5 text-sm"
					>
						<Checkbox
							checked={markPlanItemDone}
							onCheckedChange={(v) => (markPlanItemDone = Boolean(v))}
						/>
						<span class="flex-1">
							<ParaglideMessage
								message={m.session_wrap_mark_todo}
								inputs={{ title: timerFlow.stoppingSession.activityName }}
							>
								{#snippet i({ children })}
									<i>{@render children?.()}</i>
								{/snippet}
							</ParaglideMessage>
						</span>
					</label>
				{/if}

				<div class="space-y-2 rounded-xl border p-3">
					<Label for="wrap-next-todo" class="text-muted-foreground">
						{m.session_wrap_next_todo_label()}
					</Label>
					<Input
						id="wrap-next-todo"
						bind:value={nextTodoTitle}
						maxlength={180}
						placeholder={m.session_wrap_next_todo_placeholder()}
					/>
					{#if nextTodoTitle.trim().length > 0}
						<div class="grid grid-cols-2 gap-2 pt-1">
							<div class="space-y-1">
								<Label for="wrap-next-date" class="text-xs text-muted-foreground">
									{m.session_wrap_planned_date()}
								</Label>
								<DatePicker
									id="wrap-next-date"
									bind:value={nextTodoPlannedDate}
									placeholder={m.common_pick_date()}
									class="w-full"
								/>
							</div>
							<div class="space-y-1">
								<Label for="wrap-next-est" class="text-xs text-muted-foreground">
									{m.session_wrap_estimate_min()}
								</Label>
								<Input
									id="wrap-next-est"
									type="number"
									min={1}
									max={720}
									placeholder="30"
									bind:value={nextTodoEstimatedMinutes}
								/>
							</div>
						</div>
					{/if}
				</div>

				<Dialog.Footer class="flex-wrap justify-between gap-2 sm:justify-between">
					<div class="flex items-center gap-1">
						{#if isForgotten}
							<Button
								type="button"
								variant="ghost"
								class="text-destructive hover:text-destructive"
								disabled={timerFlow.busy}
								onclick={() => void submitStop({ discard: true })}
							>
								<Trash2 class="size-3.5" />
								{m.timer_discard()}
							</Button>
						{:else}
							<Button
								type="button"
								variant="ghost"
								disabled={timerFlow.busy}
								onclick={() => void submitStop()}
							>
								<Square class="size-3.5 fill-current" />
								{m.session_wrap_skip_stop()}
							</Button>
						{/if}
					</div>
					<Button type="submit" disabled={timerFlow.busy}>
						<Check class="size-4" />
						{m.session_wrap_save_stop()}
						<Kbd.Root
							class="ml-0.5 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
						>
							{modSymbol}
						</Kbd.Root>
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
