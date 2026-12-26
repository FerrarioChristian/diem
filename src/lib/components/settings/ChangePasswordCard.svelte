<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import { toast } from 'svelte-sonner';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as m from '#lib/paraglide/messages.js';

	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let saving = $state(false);
	let errorMsg = $state<string | null>(null);

	let canSubmit = $derived(
		currentPassword.length > 0 && newPassword.length > 0 && confirmPassword.length > 0 && !saving
	);

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = null;

		if (newPassword.length < 6) {
			errorMsg = m.settings_password_too_short();
			return;
		}
		if (newPassword !== confirmPassword) {
			errorMsg = m.settings_password_mismatch();
			return;
		}

		saving = true;
		try {
			const res = await fetch('/api/user/password', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					currentPassword,
					newPassword,
					confirmPassword
				})
			});

			if (res.ok) {
				currentPassword = '';
				newPassword = '';
				confirmPassword = '';
				toast.success(m.settings_password_updated_toast());
				return;
			}

			const payload = await res.json().catch(() => ({}));
			if (res.status === 403 || payload.error === 'INVALID_CURRENT_PASSWORD') {
				errorMsg = m.settings_password_wrong_current();
			} else {
				errorMsg = String(payload.error ?? m.settings_password_error());
			}
		} catch {
			errorMsg = m.settings_password_error();
		} finally {
			saving = false;
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<Lock class="size-4" />
			{m.settings_password_title()}
		</Card.Title>
		<Card.Description>{m.settings_password_desc()}</Card.Description>
	</Card.Header>
	<Card.Content>
		<form onsubmit={handleSubmit} class="max-w-md space-y-4">
			<div class="space-y-1.5">
				<Label for="pw-current">{m.settings_password_current()}</Label>
				<Input
					id="pw-current"
					type="password"
					autocomplete="current-password"
					required
					maxlength={128}
					bind:value={currentPassword}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="pw-new">{m.settings_password_new()}</Label>
				<Input
					id="pw-new"
					type="password"
					autocomplete="new-password"
					required
					minlength={6}
					maxlength={128}
					bind:value={newPassword}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="pw-confirm">{m.settings_password_confirm()}</Label>
				<Input
					id="pw-confirm"
					type="password"
					autocomplete="new-password"
					required
					minlength={6}
					maxlength={128}
					bind:value={confirmPassword}
				/>
			</div>

			{#if errorMsg}
				<p class="text-xs font-medium text-destructive">{errorMsg}</p>
			{/if}

			<div class="flex justify-end">
				<Button type="submit" disabled={!canSubmit}>
					{m.settings_password_submit()}
				</Button>
			</div>
		</form>
	</Card.Content>
</Card.Root>
