<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Zap from '@lucide/svelte/icons/zap';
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
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import * as m from '#lib/paraglide/messages.js';

	interface DecisionHealthResponse {
		resolved: { model: string; source: 'byok' | 'server_default' | 'unconfigured' };
		decision: { ok: boolean; latencyMs?: number; error?: string };
	}

	let apiKeyDraft = $state('');
	let model = $derived(aiAssistant.settings.decision.model);
	let saving = $state(false);
	let testing = $state(false);
	let health = $state<DecisionHealthResponse | null>(null);

	const hasSavedConfig = $derived(
		aiAssistant.settings.decision.hasApiKey || Boolean(aiAssistant.settings.decision.model)
	);
	const hasUnsavedChanges = $derived(
		model.trim() !== aiAssistant.settings.decision.model || apiKeyDraft.trim().length > 0
	);
	const canTest = $derived(
		Boolean(
			apiKeyDraft.trim() ||
			aiAssistant.settings.decision.hasApiKey ||
			aiAssistant.settings.serverDefaults.hasDecisionDefault
		)
	);

	async function saveDecisionConfig() {
		saving = true;
		try {
			await aiAssistant.saveSettings({
				section: 'decision',
				useCustom: true,
				model: model.trim(),
				...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {})
			});
			apiKeyDraft = '';
			health = null;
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
			await aiAssistant.saveSettings({ section: 'decision', clearApiKey: true });
			apiKeyDraft = '';
			health = null;
			toast.success(m.settings_ai_saved_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}

	async function testDecisionConnection() {
		testing = true;
		health = null;
		try {
			const res = await fetch('/api/ai/decision-health', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					override: {
						useCustom:
							Boolean(apiKeyDraft.trim() || model.trim()) ||
							aiAssistant.settings.decision.useCustom,
						apiKey: apiKeyDraft.trim() || undefined,
						model: model.trim() || undefined
					}
				})
			});
			const data = (await res.json()) as DecisionHealthResponse & { error?: string };
			if (!res.ok) {
				toast.error(data.error ?? `HTTP ${res.status}`);
				return;
			}
			health = data;
			if (data.decision.ok) {
				toast.success(m.settings_decision_test_ok_toast());
			} else {
				toast.error(data.decision.error ?? m.settings_ai_test_partial_toast());
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			testing = false;
		}
	}

	async function resetDecisionConfig() {
		saving = true;
		try {
			await aiAssistant.saveSettings({ section: 'decision', reset: true });
			apiKeyDraft = '';
			health = null;
			toast.success(m.settings_ai_reset_toast());
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			saving = false;
		}
	}
</script>

<Card.Root>
	<Card.Header class="flex flex-row flex-wrap items-start justify-between gap-2">
		<div class="space-y-1">
			<Card.Title class="flex items-center gap-2">
				<Zap class="size-4" />
				{m.settings_decision_title()}
			</Card.Title>
			<Card.Description>{m.settings_decision_desc()}</Card.Description>
		</div>

		{#if aiAssistant.settings.decision.hasApiKey}
			<Badge variant="secondary" class="gap-1.5 text-xs">
				<CheckCircle2 class="size-3.5 text-emerald-500" />
				{m.settings_ai_key_saved_badge()}
			</Badge>
		{:else if aiAssistant.settings.serverDefaults.hasDecisionDefault}
			<Badge variant="secondary" class="text-xs">
				{m.settings_decision_server_default_badge()}
			</Badge>
		{:else}
			<Badge variant="outline" class="text-xs">
				{m.settings_decision_key_required_badge()}
			</Badge>
		{/if}
	</Card.Header>
	<Card.Content class="space-y-4">
		<div class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<Label for="decision-api-key">{m.settings_decision_api_key_label()}</Label>
					{#if aiAssistant.settings.decision.hasApiKey}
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
					{/if}
				</div>
				<Input
					id="decision-api-key"
					name="timetrack-decision-api-key"
					type="password"
					autocomplete="new-password"
					data-1p-ignore="true"
					data-lpignore="true"
					bind:value={apiKeyDraft}
					placeholder={aiAssistant.settings.decision.hasApiKey
						? m.settings_ai_key_keep_placeholder()
						: m.settings_decision_api_key_placeholder()}
				/>
				<p class="text-xs text-muted-foreground">{m.settings_decision_api_key_hint()}</p>
			</div>

			<div class="space-y-1.5">
				<Label for="decision-model">{m.settings_decision_model_label()}</Label>
				<Input
					id="decision-model"
					bind:value={model}
					placeholder={aiAssistant.settings.serverDefaults.decisionModel}
				/>
				<p class="text-xs text-muted-foreground">{m.settings_decision_model_hint()}</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<Button type="button" onclick={saveDecisionConfig} disabled={saving || !hasUnsavedChanges}>
				{#if saving}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{:else}
					<Save class="mr-2 size-4" />
				{/if}
				{m.common_save()}
			</Button>
			<Button
				type="button"
				variant="outline"
				onclick={testDecisionConnection}
				disabled={testing || !canTest}
			>
				{#if testing}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{/if}
				{m.settings_decision_test_btn()}
			</Button>
			{#if hasSavedConfig}
				<Button type="button" variant="ghost" onclick={resetDecisionConfig} disabled={saving}>
					<RotateCcw class="mr-2 size-4" />
					{m.settings_ai_reset_btn()}
				</Button>
			{/if}
		</div>

		{#if health}
			<Alert.Root variant={health.decision.ok ? 'default' : 'destructive'}>
				{#if health.decision.ok}
					<CheckCircle2 class="size-4" />
				{:else}
					<AlertCircle class="size-4" />
				{/if}
				<Alert.Title>{m.settings_decision_status_title()}</Alert.Title>
				<Alert.Description class="space-y-1 text-xs">
					{#if health.decision.ok}
						<div>
							{m.settings_ai_status_ok()} · <span class="font-mono">{health.resolved.model}</span>
							{#if health.decision.latencyMs !== undefined}
								· {health.decision.latencyMs}ms
							{/if}
						</div>
					{:else}
						<div>{health.decision.error}</div>
					{/if}
				</Alert.Description>
			</Alert.Root>
		{/if}
	</Card.Content>
</Card.Root>
