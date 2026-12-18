<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Zap from '@lucide/svelte/icons/zap';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { aiAssistant } from '#lib/stores/ai-assistant.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	interface DecisionHealthResponse {
		resolved: { model: string };
		decision: { ok: boolean; latencyMs?: number; error?: string };
	}

	let testing = $state(false);
	let health = $state<DecisionHealthResponse | null>(null);
	let hasConfig = $derived(
		Boolean(aiAssistant.settings.decisionApiKey.trim() || aiAssistant.settings.decisionModel.trim())
	);

	async function testDecisionConnection() {
		testing = true;
		health = null;
		try {
			const config = aiAssistant.getDecisionRequestConfig();
			const res = await fetch('/api/ai/decision-health', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(config ? { config } : {})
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

	function resetDecisionConfig() {
		aiAssistant.updateSettings({
			useCustomDecisionConfig: false,
			decisionApiKey: '',
			decisionModel: ''
		});
		health = null;
		toast.success(m.settings_ai_reset_toast());
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<Zap class="size-4" />
			{m.settings_decision_title()}
		</Card.Title>
		<Card.Description>{m.settings_decision_desc()}</Card.Description>
	</Card.Header>
	<Card.Content class="space-y-4">
		<div class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="decision-api-key">{m.settings_decision_api_key_label()}</Label>
				<Input
					id="decision-api-key"
					name="timetrack-decision-api-key"
					type="password"
					autocomplete="new-password"
					data-1p-ignore="true"
					data-lpignore="true"
					value={aiAssistant.settings.decisionApiKey}
					oninput={(e) => aiAssistant.updateSettings({ decisionApiKey: e.currentTarget.value })}
					placeholder={m.settings_decision_api_key_placeholder()}
				/>
				<p class="text-xs text-muted-foreground">{m.settings_decision_api_key_hint()}</p>
			</div>

			<div class="space-y-1.5">
				<Label for="decision-model">{m.settings_decision_model_label()}</Label>
				<Input
					id="decision-model"
					value={aiAssistant.settings.decisionModel}
					oninput={(e) => aiAssistant.updateSettings({ decisionModel: e.currentTarget.value })}
					placeholder="gemini-decision-2"
				/>
				<p class="text-xs text-muted-foreground">{m.settings_decision_model_hint()}</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<Button
				type="button"
				variant="outline"
				onclick={testDecisionConnection}
				disabled={testing || !aiAssistant.settings.decisionApiKey.trim()}
			>
				{#if testing}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{/if}
				{m.settings_decision_test_btn()}
			</Button>
			{#if hasConfig}
				<Button type="button" variant="ghost" onclick={resetDecisionConfig}>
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
