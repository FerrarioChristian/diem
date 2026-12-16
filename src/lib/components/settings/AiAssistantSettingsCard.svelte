<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { aiAssistant } from '#lib/stores/ai-assistant.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	interface LlmHealthResult {
		resolved: { baseUrl: string; model: string };
		llm: { ok: boolean; modelsCount?: number; error?: string };
	}

	let testing = $state(false);
	let llmHealth = $state<LlmHealthResult | null>(null);

	async function testLlmConnection() {
		testing = true;
		llmHealth = null;
		try {
			const res = await fetch('/api/ai/health', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ config: aiAssistant.getRequestConfig() })
			});
			const data = (await res.json()) as LlmHealthResult & { error?: string };
			if (!res.ok) {
				toast.error(data.error ?? `HTTP ${res.status}`);
				return;
			}
			llmHealth = data;
			if (data.llm.ok) {
				toast.success(m.settings_ai_llm_test_ok_toast());
			} else {
				toast.error(data.llm.error ?? m.settings_ai_test_partial_toast());
			}
		} catch (err) {
			toast.error(err instanceof Error ? err.message : String(err));
		} finally {
			testing = false;
		}
	}

	function resetLlm() {
		aiAssistant.updateSettings({
			useCustomConfig: false,
			baseUrl: '',
			model: '',
			apiKey: '',
			enableThinking: false
		});
		llmHealth = null;
		toast.success(m.settings_ai_reset_toast());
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
					{aiAssistant.settings.useCustomConfig
						? m.settings_ai_custom_toggle_desc()
						: m.settings_ai_default_summary()}
				</p>
			</div>
			<Switch
				id="ai-custom-toggle"
				checked={aiAssistant.settings.useCustomConfig}
				onCheckedChange={(checked) => aiAssistant.updateSettings({ useCustomConfig: checked })}
			/>
		</div>

		{#if aiAssistant.settings.useCustomConfig}
			<Separator />

			<div class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="ai-base-url">{m.settings_ai_base_url_label()}</Label>
					<Input
						id="ai-base-url"
						type="url"
						value={aiAssistant.settings.baseUrl}
						oninput={(e) => aiAssistant.updateSettings({ baseUrl: e.currentTarget.value })}
						placeholder="http://192.168.0.3:8080/v1"
					/>
					<p class="text-xs text-muted-foreground">{m.settings_ai_base_url_hint()}</p>
				</div>

				<div class="space-y-1.5">
					<Label for="ai-model">{m.settings_ai_model_label()}</Label>
					<Input
						id="ai-model"
						value={aiAssistant.settings.model}
						oninput={(e) => aiAssistant.updateSettings({ model: e.currentTarget.value })}
						placeholder="gemma-4-12b-it-Q4_K_M"
					/>
					<p class="text-xs text-muted-foreground">{m.settings_ai_model_hint()}</p>
				</div>
			</div>

			<div class="space-y-1.5">
				<Label for="ai-api-key">{m.settings_ai_api_key_label()}</Label>
				<Input
					id="ai-api-key"
					name="timetrack-llm-api-key"
					type="password"
					autocomplete="new-password"
					data-1p-ignore="true"
					data-lpignore="true"
					value={aiAssistant.settings.apiKey}
					oninput={(e) => aiAssistant.updateSettings({ apiKey: e.currentTarget.value })}
					placeholder={m.settings_ai_api_key_placeholder()}
				/>
				<p class="text-xs text-muted-foreground">{m.settings_ai_api_key_hint()}</p>
			</div>

			<div class="flex items-center justify-between gap-4 rounded-lg border p-3">
				<div class="space-y-0.5">
					<Label for="ai-thinking">{m.settings_ai_thinking_label()}</Label>
					<p class="text-xs text-muted-foreground">{m.settings_ai_thinking_desc()}</p>
				</div>
				<Switch
					id="ai-thinking"
					checked={aiAssistant.settings.enableThinking}
					onCheckedChange={(checked) => aiAssistant.updateSettings({ enableThinking: checked })}
				/>
			</div>
		{/if}

		<div class="flex flex-wrap items-center gap-2">
			<Button type="button" variant="outline" onclick={testLlmConnection} disabled={testing}>
				{#if testing}
					<LoaderCircle class="mr-2 size-4 animate-spin" />
				{/if}
				{m.settings_ai_test_llm_btn()}
			</Button>
			{#if aiAssistant.settings.useCustomConfig}
				<Button type="button" variant="ghost" onclick={resetLlm}>
					<RotateCcw class="mr-2 size-4" />
					{m.settings_ai_reset_btn()}
				</Button>
			{/if}
		</div>

		{#if llmHealth}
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
