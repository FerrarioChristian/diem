<script lang="ts">
	import { enhance } from '$app/forms';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import DiemLogo from '#lib/components/shared/DiemLogo.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let submitting = $state(false);
	let demoLoading = $state(false);

	let errorText = $derived(
		form?.error === 'INVALID_CREDENTIALS' ? m.auth_invalid_credentials() : form?.error
	);
</script>

<svelte:head>
	<title>{m.auth_sign_in()} · {m.app_name()}</title>
</svelte:head>

<div class="mb-6 flex flex-col items-center gap-2 text-center">
	<div
		class="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
	>
		<DiemLogo class="size-5" />
	</div>
	<h1 class="text-xl font-semibold tracking-tight">{m.auth_login_title()}</h1>
	<p class="text-sm text-muted-foreground">{m.auth_login_subtitle()}</p>
</div>

<Card.Root>
	<Card.Content class="space-y-4">
		{#if data.loggedOut}
			<div
				class="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
			>
				{m.auth_logged_out_notice()}
			</div>
		{/if}

		{#if errorText}
			<Alert.Root variant="destructive" class="py-2">
				<Alert.Description class="text-xs">{errorText}</Alert.Description>
			</Alert.Root>
		{/if}

		<form
			method="POST"
			action="?/login"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					submitting = false;
					await update();
				};
			}}
			class="space-y-4"
		>
			<div class="space-y-1.5">
				<Label for="username">{m.auth_username()}</Label>
				<Input
					id="username"
					name="username"
					type="text"
					autocomplete="username"
					required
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
					autocomplete="current-password"
					required
				/>
			</div>

			<Button type="submit" class="w-full" disabled={submitting || demoLoading}>
				{#if submitting}
					<LoaderCircle class="size-4 animate-spin" />
				{/if}
				{m.auth_sign_in()}
			</Button>
		</form>

		<div class="relative flex items-center py-1">
			<Separator class="flex-1" />
			<span class="px-3 text-xs text-muted-foreground">{m.auth_demo_divider()}</span>
			<Separator class="flex-1" />
		</div>

		<form
			method="POST"
			action="?/demo"
			use:enhance={() => {
				demoLoading = true;
				return async ({ update }) => {
					demoLoading = false;
					await update();
				};
			}}
			class="space-y-2"
		>
			<Button type="submit" variant="outline" class="w-full" disabled={submitting || demoLoading}>
				{#if demoLoading}
					<LoaderCircle class="size-4 animate-spin" />
				{:else}
					<Sparkles class="size-4 text-amber-500" />
				{/if}
				{m.auth_demo_button()}
			</Button>
			<p class="text-center font-mono text-xs text-muted-foreground">
				{m.auth_demo_hint()}
			</p>
		</form>
	</Card.Content>
</Card.Root>

<p class="mt-4 text-center text-sm text-muted-foreground">
	{m.auth_no_account()}
	<a href="/register" class="font-medium text-foreground underline-offset-4 hover:underline">
		{m.auth_sign_up()}
	</a>
</p>
