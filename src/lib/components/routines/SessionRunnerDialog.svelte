<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Play from '@lucide/svelte/icons/play';
	import Pause from '@lucide/svelte/icons/pause';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Check from '@lucide/svelte/icons/check';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Plus from '@lucide/svelte/icons/plus';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Zap from '@lucide/svelte/icons/zap';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { createModalKeymap, handleRovingRadioKeydown } from '#lib/shortcuts/dialog.js';
	import { computeElapsedSeconds, computeTimerSnapshot } from '#lib/domain/timer.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { formatDeltaSeconds, formatDuration, formatMinSec } from '#lib/utils/duration.js';
	import type { RoutineSessionSummary, RoutineView } from '#lib/server/services/routine.service.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		session: RoutineSessionSummary | null;
		onClose: () => void;
	}

	type RunnerPhase = 'setup' | 'running' | 'summary';
	type RunnerMode = 'calibration' | 'flow';

	interface RecordedStep {
		routineId: string;
		name: string;
		estimatedMinutes: number;
		actualDurationSeconds: number;
		skipped: boolean;
	}

	let { open = $bindable(), session, onClose }: Props = $props();

	let phase = $state<RunnerPhase>('setup');
	let mode = $state<RunnerMode>('calibration');
	let queue = $state<RoutineView[]>([]);
	let currentIndex = $state(0);
	let accumulatedSeconds = $state(0);
	let segmentStartedAtMs = $state<number | null>(null);
	let bonusFlowSeconds = $state(0);
	let paused = $state(false);
	let wasOpen = false;
	let checkedMap = $state<Record<string, boolean>>({});
	let results = $state<RecordedStep[]>([]);
	let saving = $state(false);
	let updatedEstimateIds = $state<Record<string, number>>({});
	let dialogContentEl = $state<HTMLElement | null>(null);
	let calBtnEl = $state<HTMLButtonElement | null>(null);
	let flowBtnEl = $state<HTMLButtonElement | null>(null);

	function triggerPrimaryAction() {
		if (phase === 'setup') beginSession();
		else if (phase === 'running' && currentTask) advanceTask(false);
		else if (phase === 'summary') void saveAll();
	}

	function pauseClock() {
		if (paused) return;
		accumulatedSeconds = computeElapsedSeconds(accumulatedSeconds, segmentStartedAtMs, Date.now());
		segmentStartedAtMs = null;
		paused = true;
	}

	function togglePause() {
		if (paused) {
			segmentStartedAtMs = Date.now();
			paused = false;
		} else {
			pauseClock();
		}
	}

	function resetStepClock(startRunning: boolean) {
		accumulatedSeconds = 0;
		segmentStartedAtMs = startRunning ? Date.now() : null;
		bonusFlowSeconds = 0;
		paused = !startRunning;
	}

	let currentTask = $derived(queue[currentIndex] ?? null);
	let currentTargetSeconds = $derived(
		currentTask ? currentTask.estimatedMinutes * 60 + bonusFlowSeconds : 0
	);
	let timerSnapshot = $derived.by(() => {
		const running = phase === 'running' && !paused && segmentStartedAtMs !== null;
		return computeTimerSnapshot({
			mode: mode === 'flow' ? 'countdown' : 'stopwatch',
			accumulatedSeconds,
			segmentStartedAtMs: running ? segmentStartedAtMs : null,
			targetSeconds: currentTargetSeconds,
			nowMs: running ? liveClock.nowMs : 0
		});
	});
	let elapsedSeconds = $derived(timerSnapshot.elapsedSeconds);
	let flowRemainingSeconds = $derived(timerSnapshot.remainingSeconds);

	const handleRunnerKeydown = createModalKeymap(
		[
			{ keys: 'Mod+Enter', run: triggerPrimaryAction },
			{
				keys: ['ArrowLeft', 'H'],
				when: () => phase === 'setup',
				run: () => (mode = 'calibration')
			},
			{
				keys: ['ArrowRight', 'L'],
				when: () => phase === 'setup',
				run: () => (mode = 'flow')
			},
			{
				keys: 'Space',
				when: () => phase === 'running' && Boolean(currentTask),
				run: togglePause
			},
			{
				keys: ['+', '='],
				when: () => phase === 'running' && mode === 'flow' && Boolean(currentTask),
				run: () => (bonusFlowSeconds += 60)
			},
			{ keys: 'Enter', run: triggerPrimaryAction }
		],
		{ when: () => Boolean(session) }
	);

	let progressPercent = $derived(
		queue.length > 0 ? Math.round((currentIndex / queue.length) * 100) : 0
	);

	let completedResults = $derived(results.filter((r) => !r.skipped));
	let totalEstimatedSeconds = $derived(
		completedResults.reduce((acc, r) => acc + r.estimatedMinutes * 60, 0)
	);
	let totalActualSeconds = $derived(
		completedResults.reduce((acc, r) => acc + r.actualDurationSeconds, 0)
	);
	let totalDeltaSeconds = $derived(totalActualSeconds - totalEstimatedSeconds);

	$effect(() => {
		const opening = open && !wasOpen;
		wasOpen = open;
		if (opening && session) {
			phase = 'setup';
			mode = 'calibration';
			queue = [...session.dueRoutines];
			currentIndex = 0;
			resetStepClock(false);
			paused = false;
			checkedMap = {};
			results = [];
			updatedEstimateIds = {};
		}
	});

	$effect(() => {
		if (
			open &&
			phase === 'running' &&
			!paused &&
			mode === 'flow' &&
			currentTask &&
			elapsedSeconds >= currentTargetSeconds
		) {
			advanceTask(false);
		}
	});

	function beginSession() {
		if (queue.length === 0) return;
		phase = 'running';
		currentIndex = 0;
		resetStepClock(true);
		checkedMap = {};
	}

	function advanceTask(skipped: boolean) {
		if (!currentTask) return;
		const actualSec = skipped
			? 0
			: elapsedSeconds > 0
				? elapsedSeconds
				: currentTask.estimatedMinutes * 60;

		results = [
			...results,
			{
				routineId: currentTask.id,
				name: currentTask.name,
				estimatedMinutes: currentTask.estimatedMinutes,
				actualDurationSeconds: actualSec,
				skipped
			}
		];

		if (currentIndex + 1 < queue.length) {
			currentIndex += 1;
			resetStepClock(true);
			checkedMap = {};
		} else {
			phase = 'summary';
			pauseClock();
		}
	}

	async function applyCalibratedEstimate(step: RecordedStep) {
		const suggestedMin = Math.max(1, Math.round(step.actualDurationSeconds / 60));
		const res = await fetch(`/api/routines/${step.routineId}/estimate`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ estimatedMinutes: suggestedMin })
		});
		if (res.ok) {
			updatedEstimateIds = { ...updatedEstimateIds, [step.routineId]: suggestedMin };
			toast.success(
				m.runner_updated_estimate_toast({ name: step.name, minutes: String(suggestedMin) })
			);
		} else {
			toast.error(m.runner_update_estimate_error());
		}
	}

	async function saveAll() {
		if (completedResults.length === 0 || saving) {
			onClose();
			return;
		}
		saving = true;
		try {
			const res = await fetch('/api/routines/complete-session', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					items: completedResults.map((r) => ({
						routineId: r.routineId,
						actualDurationSeconds: r.actualDurationSeconds,
						notes: mode === 'calibration' ? m.runner_note_calibration() : m.runner_note_flow()
					}))
				})
			});
			if (res.ok) {
				toast.success(m.runner_saved_completions_toast({ count: String(completedResults.length) }));
				onClose();
				await invalidateAll();
			} else {
				toast.error(m.runner_save_error());
			}
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(nextOpen) => {
		if (!nextOpen && phase === 'running') {
			pauseClock();
		}
	}}
>
	<Dialog.Content
		bind:ref={dialogContentEl}
		tabindex={-1}
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			dialogContentEl?.focus();
		}}
		onkeydown={handleRunnerKeydown}
		class="max-h-[90vh] overflow-y-auto sm:max-w-xl"
	>
		{#if session}
			{#if phase === 'setup'}
				<Dialog.Header>
					<div class="flex items-center gap-2">
						<Badge variant="secondary">{session.sessionGroup}</Badge>
						<span class="font-mono text-xs text-muted-foreground">
							{m.runner_tasks_summary({
								count: String(queue.length),
								minutes: String(session.totalEstimatedMinutesDue)
							})}
						</span>
					</div>
					<Dialog.Title class="pt-1">{m.runner_title()}</Dialog.Title>
					<Dialog.Description>
						{m.runner_setup_desc({ count: String(queue.length) })}
					</Dialog.Description>
				</Dialog.Header>

				<div
					role="radiogroup"
					tabindex={-1}
					aria-label={m.runner_mode_aria()}
					onkeydown={(e) =>
						handleRovingRadioKeydown(
							e,
							['calibration', 'flow'] as const,
							mode,
							(next) => (mode = next),
							(val) => (val === 'calibration' ? calBtnEl : flowBtnEl)
						)}
					class="grid gap-3 py-3 sm:grid-cols-2"
				>
					<button
						bind:this={calBtnEl}
						type="button"
						role="radio"
						aria-checked={mode === 'calibration'}
						tabindex={mode === 'calibration' ? 0 : -1}
						onclick={() => (mode = 'calibration')}
						class="flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors {mode ===
						'calibration'
							? 'border-foreground bg-muted/60'
							: 'border-border hover:bg-muted/30'}"
					>
						<div class="flex items-center gap-2">
							<SlidersHorizontal class="size-4 text-emerald-500" />
							<span class="text-sm font-semibold">{m.runner_mode_calibration()}</span>
						</div>
						<p class="text-sm text-muted-foreground">{m.runner_mode_calibration_desc()}</p>
					</button>

					<button
						bind:this={flowBtnEl}
						type="button"
						role="radio"
						aria-checked={mode === 'flow'}
						tabindex={mode === 'flow' ? 0 : -1}
						onclick={() => (mode = 'flow')}
						class="flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors {mode ===
						'flow'
							? 'border-foreground bg-muted/60'
							: 'border-border hover:bg-muted/30'}"
					>
						<div class="flex items-center gap-2">
							<Zap class="size-4 text-amber-500" />
							<span class="text-sm font-semibold">{m.runner_mode_flow()}</span>
						</div>
						<p class="text-sm text-muted-foreground">{m.runner_mode_flow_desc()}</p>
					</button>
				</div>

				<div class="rounded-xl border p-3">
					<p class="mb-2 text-xs font-medium text-muted-foreground">{m.runner_session_queue()}</p>
					<ol class="space-y-1.5 text-sm">
						{#each queue as r, idx (r.id)}
							<li class="flex items-center justify-between gap-2">
								<span class="truncate">
									<span class="mr-1.5 font-mono text-xs text-muted-foreground">{idx + 1}.</span>
									{r.name}
								</span>
								<span class="font-mono text-xs text-muted-foreground">~{r.estimatedMinutes}m</span>
							</li>
						{/each}
					</ol>
				</div>

				<Dialog.Footer class="pt-2">
					<Button variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
					<Button class="bg-emerald-600 text-white hover:bg-emerald-700" onclick={beginSession}>
						<Play class="size-4 fill-current" />
						{m.routines_start_session()}
						<Kbd.Root class="ml-0.5 hidden bg-white/20 text-white sm:inline-flex">↵</Kbd.Root>
					</Button>
				</Dialog.Footer>
			{:else if phase === 'running' && currentTask}
				<Dialog.Header>
					<div class="flex items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<Badge variant="secondary">{session.sessionGroup}</Badge>
							<Badge variant="outline">
								{mode === 'calibration' ? m.runner_badge_calibration() : m.runner_badge_flow()}
							</Badge>
						</div>
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{m.runner_task_progress({
								current: String(currentIndex + 1),
								total: String(queue.length)
							})}
						</span>
					</div>
					<Progress value={progressPercent} class="mt-2" />
					<Dialog.Title class="pt-3 text-xl">{currentTask.name}</Dialog.Title>
					{#if currentTask.description}
						<Dialog.Description>{currentTask.description}</Dialog.Description>
					{/if}
				</Dialog.Header>

				<div class="space-y-5 py-3">
					<div class="flex flex-col items-center gap-3 rounded-xl border bg-muted/25 py-6">
						<span class="font-mono text-4xl font-semibold tracking-tight tabular-nums">
							{formatMinSec(mode === 'flow' ? flowRemainingSeconds : elapsedSeconds)}
						</span>
						<span class="text-sm text-muted-foreground">
							{m.runner_estimated_line({ minutes: String(currentTask.estimatedMinutes) })}
							{#if mode === 'calibration' && elapsedSeconds > currentTask.estimatedMinutes * 60}
								<span class="ml-1.5 font-medium text-amber-600 dark:text-amber-400">
									({formatDeltaSeconds(elapsedSeconds - currentTask.estimatedMinutes * 60)})
								</span>
							{/if}
						</span>

						<div class="flex flex-wrap items-center justify-center gap-2 pt-1">
							<Button size="sm" variant="outline" onclick={togglePause}>
								{#if paused}
									<Play class="size-3.5" />
									{m.pomodoro_resume()}
								{:else}
									<Pause class="size-3.5" />
									{m.pomodoro_pause()}
								{/if}
							</Button>
							{#if mode === 'flow'}
								<Button size="sm" variant="outline" onclick={() => (bonusFlowSeconds += 60)}>
									<Plus class="size-3.5" />
									{m.runner_extend_minute()}
								</Button>
							{/if}
							<Button
								size="icon-sm"
								variant="outline"
								onclick={() => resetStepClock(!paused)}
								aria-label={m.pomodoro_reset()}
							>
								<RotateCcw class="size-3.5" />
							</Button>
						</div>
					</div>

					{#if currentTask.checklistItems.length > 0}
						<div class="space-y-2 rounded-xl border p-3">
							<p class="text-xs font-medium text-muted-foreground">{m.routines_checklist()}</p>
							<div class="space-y-2">
								{#each currentTask.checklistItems as item (item.id)}
									<label class="flex cursor-pointer items-center gap-2.5 text-sm">
										<Checkbox
											checked={Boolean(checkedMap[item.id])}
											onCheckedChange={(val) => {
												checkedMap = { ...checkedMap, [item.id]: Boolean(val) };
											}}
										/>
										<span class={checkedMap[item.id] ? 'text-muted-foreground line-through' : ''}>
											{item.label}
										</span>
									</label>
								{/each}
							</div>
						</div>
					{/if}
				</div>

				<Dialog.Footer class="flex-wrap justify-between gap-2 sm:justify-between">
					<Button variant="ghost" size="sm" onclick={() => advanceTask(true)}>
						<SkipForward class="size-3.5" />
						{m.runner_skip()}
					</Button>

					<Button
						class="bg-emerald-600 text-white hover:bg-emerald-700"
						onclick={() => advanceTask(false)}
					>
						<Check class="size-4" />
						{currentIndex + 1 < queue.length ? m.runner_done_next() : m.runner_done_finish()}
						<Kbd.Root class="ml-0.5 hidden bg-white/20 text-white sm:inline-flex">↵</Kbd.Root>
					</Button>
				</Dialog.Footer>
			{:else if phase === 'summary'}
				<Dialog.Header>
					<Dialog.Title class="flex items-center gap-2">
						<Sparkles class="size-4 text-emerald-500" />
						{m.runner_summary_title()}
					</Dialog.Title>
					<Dialog.Description>{m.runner_summary_subtitle()}</Dialog.Description>
				</Dialog.Header>

				<div class="space-y-4 py-2">
					<div class="grid grid-cols-3 gap-3 rounded-xl border bg-muted/25 p-3 text-center">
						<div>
							<p class="text-xs text-muted-foreground">{m.runner_col_estimated()}</p>
							<p class="font-mono text-base font-semibold tabular-nums">
								{formatDuration(totalEstimatedSeconds, { showSeconds: true })}
							</p>
						</div>
						<div>
							<p class="text-xs text-muted-foreground">{m.runner_col_actual()}</p>
							<p class="font-mono text-base font-semibold tabular-nums">
								{formatDuration(totalActualSeconds, { showSeconds: true })}
							</p>
						</div>
						<div>
							<p class="text-xs text-muted-foreground">{m.runner_col_delta()}</p>
							<p
								class="font-mono text-base font-semibold tabular-nums {totalDeltaSeconds <= 0
									? 'text-emerald-600 dark:text-emerald-400'
									: 'text-amber-600 dark:text-amber-400'}"
							>
								{formatDeltaSeconds(totalDeltaSeconds)}
							</p>
						</div>
					</div>

					<div class="overflow-hidden rounded-xl border">
						<Table.Root>
							<Table.Header>
								<Table.Row>
									<Table.Head>{m.runner_col_routine()}</Table.Head>
									<Table.Head class="text-right">{m.runner_col_estimated()}</Table.Head>
									<Table.Head class="text-right">{m.runner_col_actual()}</Table.Head>
									<Table.Head class="text-right">{m.runner_col_delta()}</Table.Head>
									<Table.Head class="text-right">{m.runner_col_calibrate()}</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each results as step (step.routineId)}
									{@const estSec = step.estimatedMinutes * 60}
									{@const delta = step.actualDurationSeconds - estSec}
									{@const suggestedMin = Math.max(1, Math.round(step.actualDurationSeconds / 60))}
									<Table.Row class={step.skipped ? 'opacity-50' : ''}>
										<Table.Cell class="font-medium">{step.name}</Table.Cell>
										<Table.Cell class="text-right font-mono tabular-nums">
											{step.estimatedMinutes}m
										</Table.Cell>
										<Table.Cell class="text-right font-mono tabular-nums">
											{step.skipped ? m.runner_skipped() : formatMinSec(step.actualDurationSeconds)}
										</Table.Cell>
										<Table.Cell
											class="text-right font-mono font-medium tabular-nums {step.skipped
												? 'text-muted-foreground'
												: delta <= 0
													? 'text-emerald-600 dark:text-emerald-400'
													: 'text-amber-600 dark:text-amber-400'}"
										>
											{step.skipped ? '—' : formatDeltaSeconds(delta)}
										</Table.Cell>
										<Table.Cell class="text-right">
											{#if !step.skipped && suggestedMin !== step.estimatedMinutes}
												{#if updatedEstimateIds[step.routineId]}
													<span class="text-xs font-medium text-emerald-600 dark:text-emerald-400">
														{updatedEstimateIds[step.routineId]}m ✓
													</span>
												{:else}
													<Button
														size="xs"
														variant="outline"
														onclick={() => applyCalibratedEstimate(step)}
													>
														{m.runner_set_minutes({ minutes: String(suggestedMin) })}
													</Button>
												{/if}
											{:else}
												<span class="text-xs text-muted-foreground">—</span>
											{/if}
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				</div>

				<Dialog.Footer>
					<Button variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
					<Button
						disabled={saving}
						class="bg-emerald-600 text-white hover:bg-emerald-700"
						onclick={saveAll}
					>
						<Check class="size-4" />
						{m.runner_save_session()}
					</Button>
				</Dialog.Footer>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
