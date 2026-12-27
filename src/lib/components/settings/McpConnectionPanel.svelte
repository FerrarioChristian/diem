<script lang="ts">
	import { toast } from 'svelte-sonner';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Unlink from '@lucide/svelte/icons/unlink';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Save from '@lucide/svelte/icons/save';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import * as m from '#lib/paraglide/messages.js';

	interface McpHealthResult {
		resolved: { mcpUrl: string; hasMcpToken: boolean };
		mcp?: { ok: boolean; toolNames: string[]; error?: string };
	}

	let testing = $state(false);
	let saving = $state(false);
	let mcpHealth = $state<McpHealthResult | null>(null);
	let showPasteInput = $state(false);
	let tokenDraft = $state('');
	let useCustomUrl = $state(false);
	let mcpUrl = $state('');

	let lastSyncedKey = '';
	$effect(() => {
		const mcp = aiAssistant.settings.mcp;
		const nextKey = JSON.stringify([mcp.useCustomUrl, mcp.url]);
		if (nextKey === lastSyncedKey) return;
		lastSyncedKey = nextKey;
		useCustomUrl = mcp.useCustomUrl;
		mcpUrl = mcp.url;
	});

	const hasUnsavedUrl = $derived(
		useCustomUrl !== aiAssistant.settings.mcp.useCustomUrl ||
			mcpUrl.trim() !== aiAssistant.settings.mcp.url
	);

	async function savePastedToken() {
		const trimmed = tokenDraft.trim();
		if (!trimmed) return;
		saving = true;
		try {
			await aiAssistant.saveSettings({ section: 'mcp', token: trimmed });
			tokenDraft = '';
			showPasteInput = false;
			mcpHealth = null;
			toast.success(m.settings_ai_token_saved_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function disconnectToken() {
		saving = true;
		try {
			await aiAssistant.saveSettings({ section: 'mcp', clearToken: true });
			mcpHealth = null;
			toast.success(m.settings_mcp_token_removed_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function saveMcpUrl() {
		saving = true;
		try {
			await aiAssistant.saveSettings({
				section: 'mcp',
				useCustomUrl,
				url: mcpUrl.trim()
			});
			mcpHealth = null;
			toast.success(m.settings_ai_saved_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function handleCustomUrlToggle(checked: boolean) {
		useCustomUrl = checked;
		if (!checked && aiAssistant.settings.mcp.useCustomUrl) {
			await saveMcpUrl();
		}
	}

	async function testMcpConnection() {
		testing = true;
		mcpHealth = null;
		try {
			const res = await fetch('/api/ai/health', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					scope: 'mcp',
					override: {
						useCustomMcpUrl: useCustomUrl,
						...(useCustomUrl ? { mcpUrl: mcpUrl.trim() || undefined } : {})
					}
				})
			});
			const data = (await res.json()) as McpHealthResult & { error?: string };
			if (!res.ok) {
				toast.error(data.error ?? `HTTP ${res.status}`);
				return;
			}
			mcpHealth = data;
			if (data.mcp?.ok) {
				toast.success(m.settings_mcp_test_ok_toast());
			} else {
				toast.error(data.mcp?.error ?? m.settings_ai_test_partial_toast());
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			testing = false;
		}
	}
</script>

<div class="space-y-3 rounded-lg border bg-muted/20 p-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="space-y-0.5">
			<div class="text-sm font-medium">{m.settings_mcp_assistant_link_title()}</div>
			<p class="text-xs text-muted-foreground">{m.settings_mcp_assistant_link_desc()}</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if aiAssistant.settings.mcp.hasToken}
				<Badge variant="secondary" class="gap-1.5 font-mono text-xs">
					<CheckCircle2 class="size-3.5 text-emerald-500" />
					{aiAssistant.settings.mcp.tokenPrefix ?? 'tt_pat_…'}
				</Badge>
				<Button type="button" variant="ghost" size="xs" onclick={disconnectToken} disabled={saving}>
					<Unlink class="mr-1 size-3.5" />
					{m.settings_mcp_unlink_btn()}
				</Button>
			{:else}
				<Badge variant="outline" class="text-xs">{m.ai_token_missing_badge()}</Badge>
				<Button
					type="button"
					variant="outline"
					size="xs"
					onclick={() => (showPasteInput = !showPasteInput)}
				>
					<KeyRound class="mr-1.5 size-3.5" />
					{m.settings_mcp_paste_btn()}
				</Button>
			{/if}

			<Button
				type="button"
				variant="outline"
				size="xs"
				onclick={testMcpConnection}
				disabled={testing}
			>
				{#if testing}
					<LoaderCircle class="mr-1.5 size-3.5 animate-spin" />
				{/if}
				{m.settings_mcp_test_btn()}
			</Button>
		</div>
	</div>

	{#if showPasteInput}
		<div class="flex items-center gap-2 pt-1">
			<Input
				name="timetrack-mcp-paste-once"
				type="password"
				autocomplete="new-password"
				data-1p-ignore="true"
				data-lpignore="true"
				bind:value={tokenDraft}
				placeholder="tt_pat_..."
			/>
			<Button
				type="button"
				size="sm"
				onclick={savePastedToken}
				disabled={saving || !tokenDraft.trim()}
			>
				{m.common_save()}
			</Button>
		</div>
	{/if}

	<div class="flex items-center justify-between gap-4 pt-1">
		<div class="space-y-0.5">
			<Label for="mcp-custom-url-toggle" class="text-xs">{m.settings_mcp_custom_url_label()}</Label>
			{#if !useCustomUrl}
				<p class="text-xs text-muted-foreground">{m.settings_mcp_default_url_hint()}</p>
			{/if}
		</div>
		<Switch
			id="mcp-custom-url-toggle"
			checked={useCustomUrl}
			onCheckedChange={handleCustomUrlToggle}
		/>
	</div>

	{#if useCustomUrl}
		<div class="flex items-end gap-2">
			<div class="flex-1 space-y-1.5">
				<Label for="ai-mcp-url">{m.settings_ai_mcp_url_label()}</Label>
				<Input
					id="ai-mcp-url"
					type="url"
					bind:value={mcpUrl}
					placeholder={aiAssistant.settings.serverDefaults.mcpUrl}
				/>
			</div>
			<Button type="button" size="sm" onclick={saveMcpUrl} disabled={saving || !hasUnsavedUrl}>
				<Save class="mr-1.5 size-3.5" />
				{m.common_save()}
			</Button>
		</div>
	{/if}

	{#if mcpHealth?.mcp}
		<Alert.Root variant={mcpHealth.mcp.ok ? 'default' : 'destructive'}>
			{#if mcpHealth.mcp.ok}
				<CheckCircle2 class="size-4" />
			{:else}
				<AlertCircle class="size-4" />
			{/if}
			<Alert.Title>{m.settings_ai_status_mcp()}</Alert.Title>
			<Alert.Description class="space-y-1.5 text-xs">
				<div class="font-mono break-all">{mcpHealth.resolved.mcpUrl}</div>
				{#if mcpHealth.mcp.ok}
					<div class="flex flex-wrap gap-1 pt-0.5">
						{#each mcpHealth.mcp.toolNames as toolName (toolName)}
							<Badge variant="secondary" class="font-mono text-xs">{toolName}</Badge>
						{/each}
					</div>
				{:else}
					<div>{mcpHealth.mcp.error}</div>
				{/if}
			</Alert.Description>
		</Alert.Root>
	{/if}
</div>
