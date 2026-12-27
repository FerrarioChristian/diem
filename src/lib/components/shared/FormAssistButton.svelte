<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Button } from '#lib/components/ui/button/index.js';
	import { requestFormFieldSuggestions } from '#lib/client/ai/form-assist.js';
	import type { FormAssistTarget } from '#lib/domain/ai/form-assist.js';
	import type { AiSuggestFieldsResponse } from '#lib/schemas/ai.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		target: FormAssistTarget;
		title: string;
		description?: string;
		disabled?: boolean;
		/** Applies suggested fields to the parent form and returns human-readable labels for the toast */
		onApply: (result: AiSuggestFieldsResponse) => string[];
	}

	let { target, title, description = '', disabled = false, onApply }: Props = $props();

	let loading = $state(false);
	let canSuggest = $derived(title.trim().length >= 2 && !loading && !disabled);

	async function handleClick() {
		if (!canSuggest) return;
		loading = true;
		try {
			const res = await requestFormFieldSuggestions({
				target,
				title,
				description: description || undefined
			});

			if (res.status === 'abstain') {
				toast.info(m.ai_form_assist_abstain_toast());
				return;
			}

			const appliedLabels = onApply(res);
			if (appliedLabels.length > 0) {
				toast.success(m.ai_form_assist_applied_toast({ fields: appliedLabels.join(' · ') }));
			} else {
				toast.info(m.ai_form_assist_abstain_toast());
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			toast.error(m.ai_form_assist_error_toast({ error: message }));
		} finally {
			loading = false;
		}
	}
</script>

<Button type="button" variant="outline" size="xs" disabled={!canSuggest} onclick={handleClick}>
	{#if loading}
		<Loader2 class="size-3 animate-spin" />
		{m.ai_form_assist_loading()}
	{:else}
		<Sparkles class="size-3" />
		{m.ai_form_assist_btn()}
	{/if}
</Button>
