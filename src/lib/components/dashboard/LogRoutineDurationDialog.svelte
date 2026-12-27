<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { focusInputAfterOpen, submitFormOnModEnter } from '#lib/shortcuts/dialog.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		open: boolean;
		title: string;
		minutes: number;
		notes: string;
		onSubmit: () => void;
		onClose: () => void;
	}

	let {
		open,
		title,
		minutes = $bindable(),
		notes = $bindable(),
		onSubmit,
		onClose
	}: Props = $props();

	let minInputEl = $state<HTMLInputElement | null>(null);
	let formEl = $state<HTMLFormElement | undefined>(undefined);
</script>

<Dialog.Root
	{open}
	onOpenChange={(isOpen) => {
		if (!isOpen) onClose();
	}}
>
	<Dialog.Content
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			focusInputAfterOpen(() => minInputEl, true);
		}}
		onkeydown={(e) => submitFormOnModEnter(e, formEl)}
		class="sm:max-w-md"
	>
		<Dialog.Header>
			<Dialog.Title>
				{m.today_log_duration_title({ title })}
			</Dialog.Title>
			<Dialog.Description>
				{m.today_log_duration_desc()}
			</Dialog.Description>
		</Dialog.Header>
		<form
			bind:this={formEl}
			onsubmit={(e) => {
				e.preventDefault();
				onSubmit();
			}}
			class="space-y-4"
		>
			<div class="space-y-3 py-1">
				<div class="space-y-1.5">
					<Label for="log-dur-min">{m.today_log_duration_label()}</Label>
					<Input
						bind:ref={minInputEl}
						id="log-dur-min"
						type="number"
						min={1}
						max={720}
						bind:value={minutes}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="log-dur-notes">{m.common_notes()} ({m.common_optional()})</Label>
					<Input
						id="log-dur-notes"
						maxlength={300}
						placeholder={m.today_log_duration_notes_placeholder()}
						bind:value={notes}
					/>
				</div>
			</div>
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={onClose}>
					{m.common_cancel()}
				</Button>
				<Button type="submit">{m.today_log_duration_submit()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
