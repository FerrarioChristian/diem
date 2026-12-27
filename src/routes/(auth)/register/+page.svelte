<script lang="ts">
	import { enhance } from '$app/forms';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let submitting = $state(false);
	let detectedTz = $state('Europe/Rome');

	$effect(() => {
		try {
			detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome';
		} catch {
			detectedTz = 'Europe/Rome';
		}
	});

	let errorText = $derived(
		form?.error === 'USERNAME_TAKEN' ? m.auth_username_taken() : form?.error
	);
</script>

<svelte:head>
	<title>{m.auth_sign_up()} · {m.app_name()}</title>
</svelte:head>

<div class="mb-6 flex flex-col items-center gap-2 text-center">
	<div
		class="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
	>
		<DiemLogo class="size-5" />
	</div>
	<h1 class="text-xl font-semibold tracking-tight">{m.auth_register_title()}</h1>
	<p class="text-sm text-muted-foreground">{m.auth_register_subtitle()}</p>
</div>

<Card.Root>
	<Card.Content class="space-y-4">
		{#if errorText}
			<Alert.Root variant="destructive" class="py-2">
				<Alert.Description class="text-xs">{errorText}</Alert.Description>
			</Alert.Root>
		{/if}

		<form
			method="POST"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					submitting = false;
					await update();
				};
			}}
			class="space-y-4"
		>
			<input type="hidden" name="timezone" value={detectedTz} />

			<div class="space-y-1.5">
				<Label for="username">{m.auth_username()}</Label>
				<Input
					id="username"
					name="username"
					type="text"
					autocomplete="username"
					required
					minlength={3}
					value={form?.username ?? ''}
					placeholder="alex"
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="password">{m.auth_password()}</Label>
				<Input
					id="password"
					name="password"
					type="password"
					autocomplete="new-password"
					required
					minlength={6}
				/>
			</div>

			<div class="space-y-1.5">
				<Label for="confirmPassword">{m.auth_confirm_password()}</Label>
				<Input
					id="confirmPassword"
					name="confirmPassword"
					type="password"
					autocomplete="new-password"
					required
					minlength={6}
				/>
			</div>

			<Button type="submit" class="w-full" disabled={submitting}>
				{#if submitting}
					<LoaderCircle class="size-4 animate-spin" />
				{/if}
				{m.auth_sign_up()}
			</Button>
		</form>
	</Card.Content>
</Card.Root>

<p class="mt-4 text-center text-sm text-muted-foreground">
	{m.auth_has_account()}
	<a href="/login" class="font-medium text-foreground underline-offset-4 hover:underline">
		{m.auth_sign_in()}
	</a>
</p>
