<script lang="ts">
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Kbd from '#lib/components/ui/kbd/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { createModalKeymap } from '#lib/shortcuts/dialog.js';
	import { getFocusMeta } from '#lib/ui/focus.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	let confirmBtnEl = $state<HTMLButtonElement | null>(null);
	let incomingMeta = $derived(
		timerFlow.pendingStart ? getFocusMeta(timerFlow.pendingStart.focusLevel) : null
	);

	const handleKeydown = createModalKeymap([
		{ keys: 'Mod+Enter', run: () => timerFlow.resolveConflict('stop_conflicting') },
		{ keys: 'R', run: () => timerFlow.resolveConflict('run_both') }
	]);
</script>

<AlertDialog.Root
	open={timerFlow.conflictDialogOpen}
	onOpenChange={(v) => {
		if (!v) timerFlow.cancelConflict();
	}}
>
	<AlertDialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			confirmBtnEl?.focus();
		}}
		onkeydown={handleKeydown}
	>
		<AlertDialog.Header>
			<AlertDialog.Title class="flex items-center gap-2">
				<AlertTriangle class="size-5 text-amber-500" />
				{m.focus_conflict_title()}
			</AlertDialog.Title>
			<AlertDialog.Description>
				{timerFlow.conflictReason ?? m.focus_conflict_default_desc()}
			</AlertDialog.Description>
		</AlertDialog.Header>

		{#if timerFlow.pendingStart && incomingMeta}
			<div class="space-y-3 py-1 text-sm">
				<div class="space-y-1.5 rounded-xl border bg-muted/25 p-3">
					<p class="text-xs font-medium text-muted-foreground">
						{m.focus_conflict_currently_active()}
					</p>
					{#each timerFlow.conflictingSessions as s (s.id)}
						{@const fm = getFocusMeta(s.focusLevel)}
						<div class="flex items-center justify-between gap-2">
							<span class="font-medium">
								{s.activityName}
								{#if s.kind === 'ROUTINE'}
									<span class="ml-1 text-xs font-normal text-muted-foreground">
										{m.focus_conflict_routine_suffix()}
									</span>
								{/if}
							</span>
							<Badge variant="outline" class="gap-1.5 {fm.badgeClass}">
								<span class="size-1.5 rounded-full {fm.dotClass}"></span>
								{fm.label}
							</Badge>
						</div>
					{/each}
				</div>

				<div class="flex items-center justify-between rounded-xl border p-3">
					<div>
						<p class="text-xs text-muted-foreground">{m.focus_conflict_starting()}</p>
						<p class="font-medium">{timerFlow.pendingStart.activityName}</p>
					</div>
					<Badge variant="outline" class="gap-1.5 {incomingMeta.badgeClass}">
						<span class="size-1.5 rounded-full {incomingMeta.dotClass}"></span>
						{incomingMeta.label}
					</Badge>
				</div>
			</div>
		{/if}

		<AlertDialog.Footer class="flex-wrap gap-2">
			<Button variant="ghost" onclick={() => timerFlow.cancelConflict()}>
				{m.common_cancel()}
			</Button>
			<Button variant="outline" onclick={() => timerFlow.resolveConflict('run_both')}>
				{m.focus_conflict_run_both()}
				<Kbd.Root class="ml-1 hidden sm:inline-flex">R</Kbd.Root>
			</Button>
			<Button bind:ref={confirmBtnEl} onclick={() => timerFlow.resolveConflict('stop_conflicting')}>
				{m.focus_conflict_stop_and_start()}
				<Kbd.Root
					class="ml-1 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex"
				>
					↵
				</Kbd.Root>
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
