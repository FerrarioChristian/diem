<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { setMode, resetMode, userPrefersMode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Sun from '@lucide/svelte/icons/sun';
	import Moon from '@lucide/svelte/icons/moon';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Globe from '@lucide/svelte/icons/globe';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import User from '@lucide/svelte/icons/user';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import AiAssistantSettingsCard from '#lib/components/settings/AiAssistantSettingsCard.svelte';
	import ChangePasswordCard from '#lib/components/settings/ChangePasswordCard.svelte';
	import DecisionModelSettingsCard from '#lib/components/settings/DecisionModelSettingsCard.svelte';
	import McpConnectionPanel from '#lib/components/settings/McpConnectionPanel.svelte';
	import PomodoroPreferencesCard from '#lib/components/settings/PomodoroPreferencesCard.svelte';
	import SchedulePreferencesCard from '#lib/components/settings/SchedulePreferencesCard.svelte';
	import { commandRegistry } from '#lib/stores/commands.svelte.js';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import { getLocale, locales, setLocale, type Locale } from '#lib/paraglide/runtime.js';
	import { getIntlLocale } from '#lib/utils/i18n.js';
	import * as m from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	function resolveSettingsTab(tabParam: string | null): string {
		if (tabParam === 'ai') return 'tokens';
		if (tabParam && ['general', 'tokens', 'account'].includes(tabParam)) return tabParam;
		return 'general';
	}

	let activeTab = $state(resolveSettingsTab(page.url.searchParams.get('tab')));
	let tokenName = $state('');

	$effect(() => {
		const tabParam = page.url.searchParams.get('tab');
		if (tabParam) {
			activeTab = resolveSettingsTab(tabParam);
		}
	});
	let selectedScopes = $state<string[]>(['read']);
	let expiresInDays = $state('0');
	let copiedToken = $state(false);
	let copiedConfig = $state(false);
	let copiedHttpConfig = $state(false);
	let tokenDialogOpen = $state(false);
	let mcpGuideOpen = $state(false);
	let confirmingTokenAction = $state<{
		mode: 'revoke' | 'delete';
		id: string;
		name: string;
	} | null>(null);

	const EXPIRY_LABELS = $derived<Record<string, string>>({
		'0': m.settings_expiry_never(),
		'30': m.settings_expiry_30d(),
		'90': m.settings_expiry_90d(),
		'365': m.settings_expiry_1y()
	});

	let selectedLocale = $derived<string>(getLocale());

	const LOCALE_LABELS: Record<Locale, () => string> = {
		en: m.settings_language_en,
		it: m.settings_language_it,
		fr: m.settings_language_fr,
		de: m.settings_language_de,
		es: m.settings_language_es
	};

	const languageOptions = $derived<ComboboxOption[]>(
		locales.map((locale) => ({
			value: locale,
			label: LOCALE_LABELS[locale](),
			keywords: [locale]
		}))
	);

	function handleLocaleChange(nextValue: string) {
		const nextLocale = nextValue as Locale;
		if (!locales.includes(nextLocale) || nextLocale === getLocale()) return;
		setLocale(nextLocale);
	}

	const SCOPE_DESCRIPTIONS = $derived<Record<string, { label: string; desc: string }>>({
		read: {
			label: 'read',
			desc: m.settings_scope_read_desc()
		},
		timer: {
			label: 'timer',
			desc: m.settings_scope_timer_desc()
		},
		plan: {
			label: 'plan',
			desc: m.settings_scope_plan_desc()
		}
	});

	const createdToken = $derived(
		form && 'createdToken' in form && form.createdToken ? form.createdToken : null
	);

	$effect(() => {
		if (form && 'action' in form) {
			activeTab = 'tokens';
			if ('error' in form && form.error) {
				toast.error(form.error);
			} else if (form.action === 'createToken' && createdToken) {
				toast.success(m.settings_token_created_toast({ name: createdToken.name }));
				tokenName = '';
				tokenDialogOpen = true;
			} else if (form.action === 'revokeToken') {
				toast.success(m.settings_token_revoked_toast());
			} else if (form.action === 'deleteToken') {
				toast.success(m.settings_token_deleted_toast());
			}
		}
	});

	function toggleScope(scope: string) {
		if (selectedScopes.includes(scope)) {
			selectedScopes = selectedScopes.filter((s) => s !== scope);
		} else {
			selectedScopes = [...selectedScopes, scope];
		}
	}

	async function copyText(text: string, which: 'token' | 'config' | 'http') {
		try {
			await navigator.clipboard.writeText(text);
			if (which === 'token') {
				copiedToken = true;
				setTimeout(() => (copiedToken = false), 2000);
			} else if (which === 'http') {
				copiedHttpConfig = true;
				setTimeout(() => (copiedHttpConfig = false), 2000);
			} else {
				copiedConfig = true;
				setTimeout(() => (copiedConfig = false), 2000);
			}
			toast.success(m.settings_copied_toast());
		} catch {
			toast.error(m.settings_copy_error());
		}
	}

	function formatDate(iso: string | null): string {
		if (!iso) return m.settings_never();
		return new Date(iso).toLocaleDateString(getIntlLocale(), {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}

	function buildStdioSnippet(token: string): string {
		return JSON.stringify(
			{
				mcpServers: {
					timetrack: {
						command: 'bun',
						args: ['/path/to/timetrack/mcp/server.ts'],
						env: {
							TIMETRACK_TOKEN: token
						}
					}
				}
			},
			null,
			2
		);
	}

	function buildHttpSnippet(token: string): string {
		return JSON.stringify(
			{
				mcpServers: {
					timetrack: {
						url: 'http://127.0.0.1:3001/mcp',
						headers: {
							Authorization: `Bearer ${token}`
						}
					}
				}
			},
			null,
			2
		);
	}

	const mcpConfigSnippet = $derived(
		createdToken
			? buildStdioSnippet(createdToken.token)
			: buildStdioSnippet('<YOUR_TIMETRACK_TOKEN>')
	);
	const mcpHttpSnippet = $derived(
		createdToken ? buildHttpSnippet(createdToken.token) : buildHttpSnippet('<YOUR_TIMETRACK_TOKEN>')
	);
</script>

<svelte:head>
	<title>{m.nav_settings()} · {m.app_name()}</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-6">
	<div>
		<h1 class="text-2xl font-semibold tracking-tight">{m.nav_settings()}</h1>
		<p class="mt-1 text-sm text-muted-foreground">
			{m.settings_subtitle()}
		</p>
	</div>

	<Tabs.Root bind:value={activeTab} class="space-y-6">
		<Tabs.List>
			<Tabs.Trigger value="general">{m.settings_tab_general()}</Tabs.Trigger>
			<Tabs.Trigger value="tokens">{m.settings_tab_mcp_ai()}</Tabs.Trigger>
			<Tabs.Trigger value="account">{m.settings_tab_account()}</Tabs.Trigger>
		</Tabs.List>

		<!-- GENERAL TAB -->
		<Tabs.Content value="general" class="space-y-4">
			<Card.Root>
				<Card.Header>
					<Card.Title>{m.settings_appearance_title()}</Card.Title>
					<Card.Description>{m.settings_appearance_desc()}</Card.Description>
				</Card.Header>
				<Card.Content>
					<div class="flex flex-wrap gap-2">
						<Button
							variant={userPrefersMode.current === 'light' ? 'default' : 'outline'}
							onclick={() => setMode('light')}
						>
							<Sun class="mr-2 size-4" />
							{m.settings_theme_light()}
						</Button>
						<Button
							variant={userPrefersMode.current === 'dark' ? 'default' : 'outline'}
							onclick={() => setMode('dark')}
						>
							<Moon class="mr-2 size-4" />
							{m.settings_theme_dark()}
						</Button>
						<Button
							variant={userPrefersMode.current === 'system' ? 'default' : 'outline'}
							onclick={() => resetMode()}
						>
							<Monitor class="mr-2 size-4" />
							{m.settings_theme_system()}
						</Button>
					</div>
				</Card.Content>
			</Card.Root>

			<Card.Root>
				<Card.Header>
					<Card.Title class="flex items-center gap-2">
						<Globe class="size-4" />
						{m.settings_language_title()}
					</Card.Title>
					<Card.Description>{m.settings_language_desc()}</Card.Description>
				</Card.Header>
				<Card.Content>
					<Combobox
						id="settings-language"
						bind:value={selectedLocale}
						options={languageOptions}
						searchPlaceholder={m.settings_language_search()}
						ariaLabel={m.settings_language_title()}
						class="w-full sm:w-64"
						onValueChange={handleLocaleChange}
					/>
				</Card.Content>
			</Card.Root>

			<SchedulePreferencesCard
				currentTimezone={data.user.timezone}
				currentWakeTime={data.user.wakeTime}
				currentBedTime={data.user.bedTime}
				currentSleepTargetMinutes={data.user.sleepTargetMinutes}
			/>

			<PomodoroPreferencesCard />

			<Card.Root>
				<Card.Header>
					<Card.Title>{m.settings_shortcuts_title()}</Card.Title>
					<Card.Description>
						{m.settings_shortcuts_desc()}
					</Card.Description>
				</Card.Header>
				<Card.Content>
					<Button variant="outline" onclick={() => commandRegistry.openCheatsheet()}>
						<Keyboard class="mr-2 size-4" />
						<span>{m.shortcut_general_cheatsheet()}</span>
						<ShortcutHint id="general.cheatsheet" variant="menu" class="ml-2" />
					</Button>
				</Card.Content>
			</Card.Root>
		</Tabs.Content>

		<!-- API & MCP TOKENS + AI ASSISTANT TAB -->
		<Tabs.Content value="tokens" class="space-y-4">
			<AiAssistantSettingsCard />

			<DecisionModelSettingsCard />

			<Card.Root>
				<Card.Header class="flex flex-row flex-wrap items-start justify-between gap-3">
					<div class="space-y-1">
						<Card.Title class="flex items-center gap-2">
							<KeyRound class="size-4" />
							{m.settings_create_token_title()}
						</Card.Title>
						<Card.Description>
							{m.settings_create_token_desc_prefix()}
							<span class="font-mono">@{data.user.username}</span>.
						</Card.Description>
					</div>
					<Button type="button" variant="outline" size="sm" onclick={() => (mcpGuideOpen = true)}>
						<BookOpen class="mr-1.5 size-4" />
						{m.settings_mcp_guide_btn()}
					</Button>
				</Card.Header>
				<Card.Content class="space-y-6">
					<McpConnectionPanel />

					<Separator />

					<form method="POST" action="?/createToken" use:enhance class="space-y-4">
						<div class="grid gap-4 sm:grid-cols-2">
							<div class="space-y-1.5">
								<Label for="token-name">{m.settings_token_name_label()}</Label>
								<Input
									id="token-name"
									name="name"
									bind:value={tokenName}
									placeholder={m.settings_token_name_placeholder()}
									required
									maxlength={80}
								/>
							</div>

							<div class="space-y-1.5">
								<Label for="token-expiry">{m.settings_token_expiry_label()}</Label>
								<input type="hidden" name="expiresInDays" value={expiresInDays} />
								<Select.Root type="single" bind:value={expiresInDays}>
									<Select.Trigger id="token-expiry" class="w-full">
										<span data-slot="select-value">
											{EXPIRY_LABELS[expiresInDays] ?? m.settings_expiry_never()}
										</span>
									</Select.Trigger>
									<Select.Content>
										<Select.Group>
											<Select.Item value="0" label={m.settings_expiry_never()} />
											<Select.Item value="30" label={m.settings_expiry_30d()} />
											<Select.Item value="90" label={m.settings_expiry_90d()} />
											<Select.Item value="365" label={m.settings_expiry_1y()} />
										</Select.Group>
									</Select.Content>
								</Select.Root>
							</div>
						</div>

						<div class="space-y-2">
							<Label>{m.settings_scopes_label()}</Label>
							<div class="grid gap-2 sm:grid-cols-3">
								{#each Object.entries(SCOPE_DESCRIPTIONS) as [scope, info] (scope)}
									{@const checked = selectedScopes.includes(scope)}
									<label
										class="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors hover:bg-accent/50"
									>
										<Checkbox {checked} onCheckedChange={() => toggleScope(scope)} class="mt-0.5" />
										{#if checked}
											<input type="hidden" name="scopes" value={scope} />
										{/if}
										<div class="space-y-0.5">
											<div class="font-mono text-xs font-semibold">{info.label}</div>
											<p class="text-xs leading-snug text-muted-foreground">{info.desc}</p>
										</div>
									</label>
								{/each}
							</div>
						</div>

						<div class="flex justify-end">
							<Button type="submit" disabled={selectedScopes.length === 0 || !tokenName.trim()}>
								{m.settings_generate_token()}
							</Button>
						</div>
					</form>

					<Separator class="my-6" />

					<div class="space-y-3">
						<div>
							<h3 class="text-sm font-semibold">{m.settings_your_tokens_title()}</h3>
							<p class="text-xs text-muted-foreground">{m.settings_your_tokens_desc()}</p>
						</div>

						{#if data.tokens.length === 0}
							<p class="py-4 text-center text-sm text-muted-foreground">
								{m.settings_tokens_empty()}
							</p>
						{:else}
							<div class="divide-y">
								{#each data.tokens as tok (tok.id)}
									{@const isRevoked = tok.revokedAt !== null}
									{@const isExpired =
										tok.expiresAt !== null && new Date(tok.expiresAt).getTime() <= Date.now()}
									<div class="flex flex-wrap items-center justify-between gap-3 py-3">
										<div class="min-w-0 space-y-1">
											<div class="flex flex-wrap items-center gap-2">
												<span class="text-sm font-medium">{tok.name}</span>
												<code class="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
													{tok.tokenPrefix}…
												</code>
												{#if isRevoked}
													<Badge variant="destructive">{m.settings_token_revoked()}</Badge>
												{:else if isExpired}
													<Badge variant="secondary">{m.settings_token_expired()}</Badge>
												{:else}
													<Badge variant="outline">{m.settings_token_active()}</Badge>
												{/if}
											</div>
											<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
												<span>{m.settings_token_scopes_prefix()}</span>
												{#each tok.scopes as s (s)}
													<Badge variant="secondary" class="font-mono text-xs">{s}</Badge>
												{/each}
												<span>
													{m.settings_token_created_meta({ date: formatDate(tok.createdAt) })}
												</span>
												<span>
													{m.settings_token_last_used_meta({ date: formatDate(tok.lastUsedAt) })}
												</span>
												{#if tok.expiresAt}
													<span>
														{m.settings_token_expires_meta({ date: formatDate(tok.expiresAt) })}
													</span>
												{/if}
											</div>
										</div>

										<div class="flex items-center gap-1.5">
											{#if !isRevoked}
												<Button
													type="button"
													size="sm"
													variant="outline"
													onclick={() =>
														(confirmingTokenAction = {
															mode: 'revoke',
															id: tok.id,
															name: tok.name
														})}
												>
													{m.settings_revoke()}
												</Button>
											{/if}
											<Button
												type="button"
												size="icon-sm"
												variant="ghost"
												title={m.common_delete()}
												aria-label={m.common_delete()}
												onclick={() =>
													(confirmingTokenAction = {
														mode: 'delete',
														id: tok.id,
														name: tok.name
													})}
											>
												<Trash2 class="size-4 text-destructive" />
											</Button>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				</Card.Content>
			</Card.Root>
		</Tabs.Content>

		<!-- ACCOUNT TAB -->
		<Tabs.Content value="account" class="space-y-4">
			<Card.Root>
				<Card.Header>
					<Card.Title class="flex items-center gap-2">
						<User class="size-4" />
						{m.settings_account_title()}
					</Card.Title>
					<Card.Description>{m.settings_account_desc()}</Card.Description>
				</Card.Header>
				<Card.Content class="space-y-4">
					<div class="grid gap-3 text-sm sm:grid-cols-2">
						<div>
							<div class="text-xs text-muted-foreground">{m.settings_username()}</div>
							<div class="font-mono font-medium">@{data.user.username}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">{m.settings_timezone()}</div>
							<div class="font-mono font-medium">{data.user.timezone}</div>
						</div>
					</div>

					<Separator />

					<form method="POST" action="/logout">
						<Button type="submit" variant="destructive">
							<LogOut class="mr-2 size-4" />
							{m.nav_logout()}
						</Button>
					</form>
				</Card.Content>
			</Card.Root>

			<ChangePasswordCard />
		</Tabs.Content>
	</Tabs.Root>
</div>

<!-- Newly Created Token Dialog -->
<Dialog.Root bind:open={tokenDialogOpen}>
	<Dialog.Content class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<ShieldCheck class="size-4 text-primary" />
				{m.settings_token_alert_title()}
			</Dialog.Title>
			<Dialog.Description>
				{#if createdToken}
					{createdToken.name} · {createdToken.scopes.join(', ')}
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		{#if createdToken}
			<div class="space-y-4">
				<div class="flex items-center gap-2">
					<code
						class="flex-1 overflow-x-auto rounded border bg-muted/40 px-3 py-2 font-mono text-xs"
					>
						{createdToken.token}
					</code>
					<Button size="sm" variant="outline" onclick={() => copyText(createdToken.token, 'token')}>
						{#if copiedToken}
							<Check class="mr-1.5 size-3.5" />
							{m.settings_copied()}
						{:else}
							<Copy class="mr-1.5 size-3.5" />
							{m.settings_copy()}
						{/if}
					</Button>
				</div>

				<div class="flex flex-wrap gap-2">
					<Button
						type="button"
						variant="default"
						size="sm"
						onclick={async () => {
							try {
								await aiAssistant.saveSettings({ section: 'mcp', token: createdToken.token });
								toast.success(m.settings_ai_token_saved_toast());
								tokenDialogOpen = false;
							} catch (err) {
								toast.error(err instanceof Error ? err.message : String(err));
							}
						}}
					>
						<Sparkles class="mr-1.5 size-3.5" />
						{m.settings_ai_use_token_btn()}
					</Button>
				</div>

				<Separator />

				<div class="space-y-2">
					<div class="flex items-center justify-between">
						<span class="text-xs font-medium text-muted-foreground">
							{m.settings_mcp_http_snippet_label()}
						</span>
						<Button
							size="sm"
							variant="ghost"
							class="h-7 text-xs"
							onclick={() => copyText(mcpHttpSnippet, 'http')}
						>
							{#if copiedHttpConfig}
								<Check class="mr-1 size-3" />
								{m.settings_copied()}
							{:else}
								<Copy class="mr-1 size-3" />
								{m.settings_copy_json()}
							{/if}
						</Button>
					</div>
					<pre
						class="overflow-x-auto rounded border bg-muted/40 p-3 font-mono text-xs">{mcpHttpSnippet}</pre>
				</div>

				<div class="space-y-2">
					<div class="flex items-center justify-between">
						<span class="text-xs font-medium text-muted-foreground">
							{m.settings_mcp_snippet_label()}
						</span>
						<Button
							size="sm"
							variant="ghost"
							class="h-7 text-xs"
							onclick={() => copyText(mcpConfigSnippet, 'config')}
						>
							{#if copiedConfig}
								<Check class="mr-1 size-3" />
								{m.settings_copied()}
							{:else}
								<Copy class="mr-1 size-3" />
								{m.settings_copy_json()}
							{/if}
						</Button>
					</div>
					<pre
						class="overflow-x-auto rounded border bg-muted/40 p-3 font-mono text-xs">{mcpConfigSnippet}</pre>
				</div>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Always-available MCP Connection Tutorial Dialog -->
<Dialog.Root bind:open={mcpGuideOpen}>
	<Dialog.Content class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<BookOpen class="size-4" />
				{m.settings_mcp_guide_title()}
			</Dialog.Title>
			<Dialog.Description>{m.settings_mcp_guide_desc()}</Dialog.Description>
		</Dialog.Header>

		<div class="space-y-4">
			<div class="space-y-2">
				<div class="flex items-center justify-between">
					<span class="text-xs font-medium text-muted-foreground">
						{m.settings_mcp_http_snippet_label()}
					</span>
					<Button
						size="sm"
						variant="ghost"
						class="h-7 text-xs"
						onclick={() => copyText(mcpHttpSnippet, 'http')}
					>
						{#if copiedHttpConfig}
							<Check class="mr-1 size-3" />
							{m.settings_copied()}
						{:else}
							<Copy class="mr-1 size-3" />
							{m.settings_copy_json()}
						{/if}
					</Button>
				</div>
				<p class="text-xs text-muted-foreground">{m.settings_mcp_http_hint()}</p>
				<pre
					class="overflow-x-auto rounded border bg-muted/40 p-3 font-mono text-xs">{mcpHttpSnippet}</pre>
			</div>

			<Separator />

			<div class="space-y-2">
				<div class="flex items-center justify-between">
					<span class="text-xs font-medium text-muted-foreground">
						{m.settings_mcp_snippet_label()}
					</span>
					<Button
						size="sm"
						variant="ghost"
						class="h-7 text-xs"
						onclick={() => copyText(mcpConfigSnippet, 'config')}
					>
						{#if copiedConfig}
							<Check class="mr-1 size-3" />
							{m.settings_copied()}
						{:else}
							<Copy class="mr-1 size-3" />
							{m.settings_copy_json()}
						{/if}
					</Button>
				</div>
				<pre
					class="overflow-x-auto rounded border bg-muted/40 p-3 font-mono text-xs">{mcpConfigSnippet}</pre>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root
	open={confirmingTokenAction !== null}
	onOpenChange={(v) => {
		if (!v) confirmingTokenAction = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{confirmingTokenAction?.mode === 'revoke'
					? m.settings_token_revoke_confirm_title({ name: confirmingTokenAction.name })
					: m.settings_token_delete_confirm_title({ name: confirmingTokenAction?.name ?? '' })}
			</AlertDialog.Title>
			<AlertDialog.Description>
				{confirmingTokenAction?.mode === 'revoke'
					? m.settings_token_revoke_confirm_desc()
					: m.settings_token_delete_confirm_desc()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.common_cancel()}</AlertDialog.Cancel>
			<form
				method="POST"
				action={confirmingTokenAction?.mode === 'revoke' ? '?/revokeToken' : '?/deleteToken'}
				use:enhance={() => {
					return async ({ update }) => {
						confirmingTokenAction = null;
						await update();
					};
				}}
			>
				<input type="hidden" name="tokenId" value={confirmingTokenAction?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive">
					{confirmingTokenAction?.mode === 'revoke' ? m.settings_revoke() : m.common_delete()}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
