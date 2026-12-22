<script lang="ts">
	import { goto } from '$app/navigation';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import SendHorizontal from '@lucide/svelte/icons/send-horizontal';
	import Square from '@lucide/svelte/icons/square';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Settings from '@lucide/svelte/icons/settings';
	import Wrench from '@lucide/svelte/icons/wrench';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Zap from '@lucide/svelte/icons/zap';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';

	const aiAssistant = useAiAssistant();
	import * as m from '#lib/paraglide/messages.js';

	let draft = $state('');
	let scrollContainer = $state<HTMLDivElement | null>(null);
	let textareaRef = $state<HTMLTextAreaElement | null>(null);

	const activeModelLabel = $derived(
		aiAssistant.settings.llm.useCustom && aiAssistant.settings.llm.model
			? aiAssistant.settings.llm.model
			: aiAssistant.settings.serverDefaults.llmModel
	);

	$effect(() => {
		const count = aiAssistant.messages.length;
		const lastLen = aiAssistant.messages.at(-1)?.content.length ?? 0;
		if ((count > 0 || lastLen > 0) && scrollContainer) {
			scrollContainer.scrollTop = scrollContainer.scrollHeight;
		}
	});

	function handleSubmit(event?: Event) {
		event?.preventDefault();
		const text = draft.trim();
		if (!text || aiAssistant.isStreaming) return;
		draft = '';
		void aiAssistant.submitPrompt(text);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			handleSubmit();
		}
	}

	function openAiSettings() {
		aiAssistant.closeSheet();
		void goto('/settings?tab=tokens');
	}
</script>

<Sheet.Root bind:open={aiAssistant.sheetOpen}>
	<Sheet.Content
		side="right"
		class="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
		onOpenAutoFocus={(e) => {
			e.preventDefault();
			textareaRef?.focus();
		}}
	>
		<Sheet.Header class="border-b px-4 py-3.5 pr-12">
			<div class="flex items-center justify-between gap-2">
				<div class="flex min-w-0 items-center gap-2">
					<Sparkles class="size-4 shrink-0 text-primary" />
					<Sheet.Title class="truncate text-base">{m.ai_assistant_title()}</Sheet.Title>
				</div>
				<div class="flex shrink-0 items-center gap-1">
					<Button
						variant="ghost"
						size="icon-sm"
						onclick={openAiSettings}
						title={m.ai_open_settings()}
					>
						<Settings class="size-4" />
					</Button>
					{#if aiAssistant.messages.length > 0}
						<Button
							variant="ghost"
							size="icon-sm"
							onclick={() => aiAssistant.clearConversation()}
							title={m.ai_clear_chat()}
						>
							<Trash2 class="size-4" />
						</Button>
					{/if}
				</div>
			</div>
			<Sheet.Description class="flex items-center gap-2 text-xs">
				<Badge variant="secondary" class="max-w-56 truncate font-mono text-xs">
					{activeModelLabel}
				</Badge>
				{#if !aiAssistant.settings.mcp.hasToken}
					<Badge variant="outline" class="text-xs">{m.ai_token_missing_badge()}</Badge>
				{/if}
			</Sheet.Description>
		</Sheet.Header>

		<div bind:this={scrollContainer} class="flex-1 space-y-4 overflow-y-auto px-4 py-4">
			{#if !aiAssistant.settings.mcp.hasToken}
				<Alert.Root>
					<AlertCircle class="size-4" />
					<Alert.Title>{m.ai_setup_required_title()}</Alert.Title>
					<Alert.Description class="space-y-2">
						<p>{m.ai_setup_required_desc()}</p>
						<Button variant="outline" size="xs" onclick={openAiSettings}>
							<Settings class="mr-1.5 size-3.5" />
							{m.ai_open_settings()}
						</Button>
					</Alert.Description>
				</Alert.Root>
			{/if}

			{#if aiAssistant.messages.length === 0}
				<div class="flex flex-col items-center justify-center py-10 text-center">
					<Sparkles class="mb-3 size-8 text-muted-foreground/50" />
					<p class="text-sm font-medium">{m.ai_empty_title()}</p>
					<p class="mt-1 max-w-xs text-xs text-muted-foreground">{m.ai_empty_desc()}</p>
				</div>
			{:else}
				{#each aiAssistant.messages as msg (msg.id)}
					{#if msg.role === 'user'}
						<div class="flex justify-end">
							<div
								class="max-w-[85%] rounded-xl bg-primary px-3.5 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground"
							>
								{msg.content}
							</div>
						</div>
					{:else}
						<div class="space-y-2">
							{#if msg.escalatedFromSystem1}
								<div class="flex items-center">
									<Badge variant="outline" class="gap-1 font-mono text-xs text-muted-foreground">
										<Zap class="size-3" />
										{m.ai_router_escalated_badge({
											ms: String(msg.escalatedFromSystem1.latencyMs)
										})}
									</Badge>
								</div>
							{/if}
							{#if msg.toolCalls.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each msg.toolCalls as tc (tc.toolCallId)}
										<Collapsible.Root>
											<Collapsible.Trigger>
												<Badge
													variant={tc.status === 'error' ? 'destructive' : 'secondary'}
													class="cursor-pointer gap-1.5 font-mono text-xs"
												>
													{#if tc.status === 'running'}
														<LoaderCircle class="size-3 animate-spin" />
													{:else if tc.status === 'ok'}
														<CheckCircle2 class="size-3" />
													{:else}
														<AlertCircle class="size-3" />
													{/if}
													<Wrench class="size-3 opacity-70" />
													{tc.toolName}
												</Badge>
											</Collapsible.Trigger>
											<Collapsible.Content>
												<div
													class="mt-1.5 rounded-md border bg-muted/40 p-2 font-mono text-xs text-muted-foreground"
												>
													<div class="break-all">
														{JSON.stringify(tc.input)}
													</div>
													{#if tc.summary}
														<Separator class="my-1.5" />
														<div class="whitespace-pre-wrap">{tc.summary}</div>
													{/if}
												</div>
											</Collapsible.Content>
										</Collapsible.Root>
									{/each}
								</div>
							{/if}

							{#if msg.error}
								<Alert.Root variant="destructive">
									<AlertCircle class="size-4" />
									<Alert.Title>{m.ai_error_title()}</Alert.Title>
									<Alert.Description class="space-y-2">
										<p class="break-words">{msg.error}</p>
										<Button variant="outline" size="xs" onclick={openAiSettings}>
											{m.ai_open_settings()}
										</Button>
									</Alert.Description>
								</Alert.Root>
							{:else if msg.content}
								<div
									class="rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
								>
									{msg.content}
								</div>
							{:else if msg.pending}
								<div class="flex items-center gap-2 text-xs text-muted-foreground">
									<LoaderCircle class="size-3.5 animate-spin" />
									<span>{m.ai_thinking()}</span>
								</div>
							{/if}
						</div>
					{/if}
				{/each}
			{/if}
		</div>

		<form onsubmit={handleSubmit} class="border-t bg-background p-3">
			<div class="flex items-end gap-2">
				<Textarea
					bind:ref={textareaRef}
					bind:value={draft}
					onkeydown={handleKeydown}
					placeholder={m.ai_input_placeholder()}
					rows={2}
					class="resize-none text-sm"
					disabled={aiAssistant.isStreaming}
				/>
				{#if aiAssistant.isStreaming}
					<Button
						type="button"
						variant="destructive"
						size="icon"
						onclick={() => aiAssistant.abort()}
						title={m.ai_stop_streaming()}
					>
						<Square class="size-4" />
					</Button>
				{:else}
					<Button
						type="submit"
						size="icon"
						disabled={draft.trim().length === 0}
						title={m.ai_send()}
					>
						<SendHorizontal class="size-4" />
					</Button>
				{/if}
			</div>
		</form>
	</Sheet.Content>
</Sheet.Root>
