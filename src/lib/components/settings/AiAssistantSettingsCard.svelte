<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Save from '@lucide/svelte/icons/save';
	import X from '@lucide/svelte/icons/x';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import * as m from '#lib/paraglide/messages.js';

	interface LlmHealthResult {
		resolved: { baseUrl: string; model: string };
		llm?: { ok: boolean; modelsCount?: number; error?: string };
	}

	let useCustom = $state(false);
	let baseUrl = $state('');
	let model = $state('');
	let apiKeyDraft = $state('');
	let enableThinking = $state(false);
	let saving = $state(false);
	let testing = $state(false);
	let llmHealth = $state<LlmHealthResult | null>(null);

	let lastSyncedKey = '';
	$effect(() => {
		const llm = aiAssistant.settings.llm;
		const nextKey = JSON.stringify([llm.useCustom, llm.baseUrl, llm.model, llm.enableThinking]);
		if (nextKey === lastSyncedKey) return;
		lastSyncedKey = nextKey;
		useCustom = llm.useCustom;
		baseUrl = llm.baseUrl;
		model = llm.model;
		enableThinking = llm.enableThinking;
	});

	const hasUnsavedChanges = $derived(
		useCustom !== aiAssistant.settings.llm.useCustom ||
			baseUrl.trim() !== aiAssistant.settings.llm.baseUrl ||
			model.trim() !== aiAssistant.settings.llm.model ||
			enableThinking !== aiAssistant.settings.llm.enableThinking ||
			apiKeyDraft.trim().length > 0
	);

	async function saveLlmSettings() {
		saving = true;
		try {
			await aiAssistant.saveSettings({
				section: 'llm',
				useCustom,
				baseUrl: baseUrl.trim(),
				model: model.trim(),
				enableThinking,
				...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {})
			});
			apiKeyDraft = '';
			llmHealth = null;
			toast.success(m.settings_ai_saved_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function clearSavedApiKey() {
		saving = true;
		try {
			await aiAssistant.saveSettings({ section: 'llm', clearApiKey: true });
			apiKeyDraft = '';
			llmHealth = null;
			toast.success(m.settings_ai_saved_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function testLlmConnection() {
		testing = true;
		llmHealth = null;
		try {
			const res = await fetch('/api/ai/health', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					scope: 'llm',
					override: {
						useCustom,
						...(useCustom
							? {
									baseUrl: baseUrl.trim() || undefined,
									model: model.trim() || undefined,
									apiKey: apiKeyDraft.trim() || undefined,
									enableThinking
								}
							: {})
					}
				})
			});
			const data = (await res.json()) as LlmHealthResult & { error?: string };
			if (!res.ok) {
				toast.error(data.error ?? `HTTP ${res.status}`);
				return;
			}
			llmHealth = data;
			if (data.llm?.ok) {
				toast.success(m.settings_ai_llm_test_ok_toast());
			} else {
				toast.error(data.llm?.error ?? m.settings_ai_test_partial_toast());
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			testing = false;
		}
	}

	async function resetLlm() {
		saving = true;
		try {
			await aiAssistant.saveSettings({ section: 'llm', reset: true });
			apiKeyDraft = '';
			llmHealth = null;
			toast.success(m.settings_ai_reset_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<Sparkles class="size-4" />
			{m.settings_ai_llm_title()}
		</Card.Title>
		<Card.Description>{m.settings_ai_llm_desc()}</Card.Description>
	</Card.Header>
	<Card.Content class="space-y-4">
		<div class="flex items-center justify-between gap-4 rounded-lg border p-3">
			<div class="space-y-0.5">
				<Label for="ai-custom-toggle">{m.settings_ai_custom_toggle_label()}</Label>
				<p class="text-xs text-muted-foreground">
					{useCustom ? m.settings_ai_custom_toggle_desc() : m.settings_ai_default_summary()}
				</p>
			</div>
			<Switch id="ai-custom-toggle" bind:checked={useCustom} />
		</div>

		{#if useCustom}
			<Separator />

			<div class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="ai-base-url">{m.settings_ai_base_url_label()}</Label>
					<Input
						id="ai-base-url"
						type="url"
						bind:value={baseUrl}
						placeholder={aiAssistant.settings.serverDefaults.llmBaseUrl}
					/>
					<p class="text-xs text-muted-foreground">{m.settings_ai_base_url_hint()}</p>
				</div>

				<div class="space-y-1.5">
					<Label for="ai-model">{m.settings_ai_model_label()}</Label>
					<Input
						id="ai-model"
						bind:value={model}
						placeholder={aiAssistant.settings.serverDefaults.llmModel}
					/>
					<p class="text-xs text-muted-foreground">{m.settings_ai_model_hint()}</p>
				</div>
			</div>

			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<Label for="ai-api-key">{m.settings_ai_api_key_label()}</Label>
					{#if aiAssistant.settings.llm.hasApiKey}
						<div class="flex items-center gap-1.5">
							<Badge variant="secondary" class="text-xs">{m.settings_ai_key_saved_badge()}</Badge>
							<Button
								type="button"
								variant="ghost"
								size="xs"
								onclick={clearSavedApiKey}
								disabled={saving}
							>
								<X class="mr-1 size-3" />
								{m.settings_ai_clear_key_btn()}
							</Button>
						</div>
					{/if}
				</div>
				<Input
					id="ai-api-key"
					name="timetrack-llm-api-key"
					type="password"
					autocomplete="new-password"
					data-1p-ignore="true"
					data-lpignore="true"
					bind:value={apiKeyDraft}
					placeholder={aiAssistant.settings.llm.hasApiKey
						? m.settings_ai_key_keep_placeholder()
						: m.settings_ai_api_key_placeholder()}
				/>
				<p class="text-xs text-muted-foreground">{m.settings_ai_api_key_hint()}</p>
			</div>

			<div class="flex items-center justify-between gap-4 rounded-lg border p-3">
				<div class="space-y-0.5">
					<Label for="ai-thinking">{m.settings_ai_thinking_label()}</Label>
					<p class="text-xs text-muted-foreground">{m.settings_ai_thinking_desc()}</p>
				</div>
				<Switch id="ai-thinking" bind:checked={enableThinking} />
			</div>
		{/if}

		<div class="flex flex-wrap items-center gap-2">
			<Button type="button" onclick={saveLlmSettings} disabled={saving || !hasUnsavedChanges}>
				{#if saving}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{:else}
					<Save class="mr-2 size-4" />
				{/if}
				{m.common_save()}
			</Button>
			<Button type="button" variant="outline" onclick={testLlmConnection} disabled={testing}>
				{#if testing}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{/if}
				{m.settings_ai_test_llm_btn()}
			</Button>
			{#if aiAssistant.settings.llm.useCustom || useCustom}
				<Button type="button" variant="ghost" onclick={resetLlm} disabled={saving}>
					<RotateCcw class="mr-2 size-4" />
					{m.settings_ai_reset_btn()}
				</Button>
			{/if}
		</div>

		{#if llmHealth?.llm}
			<Alert.Root variant={llmHealth.llm.ok ? 'default' : 'destructive'}>
				{#if llmHealth.llm.ok}
					<CheckCircle2 class="size-4" />
				{:else}
					<AlertCircle class="size-4" />
				{/if}
				<Alert.Title>{m.settings_ai_status_llm()}</Alert.Title>
				<Alert.Description class="space-y-1 text-xs">
					<div class="font-mono break-all">{llmHealth.resolved.baseUrl}</div>
					{#if llmHealth.llm.ok}
						<div>
							{m.settings_ai_status_ok()} · {llmHealth.resolved.model}
						</div>
					{:else}
						<div>{llmHealth.llm.error}</div>
					{/if}
				</Alert.Description>
			</Alert.Root>
		{/if}
	</Card.Content>
</Card.Root>
