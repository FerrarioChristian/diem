<script lang="ts">
	import PlanItemDialog, {
		type PlanItemDialogMode
	} from '#lib/components/calendar/PlanItemDialog.svelte';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import * as m from '#lib/paraglide/messages.js';

	export type QuickAddMode = PlanItemDialogMode;

	interface Props {
		open: boolean;
		initialMode?: QuickAddMode;
		tomorrowStr: string;
		activities: Array<{
			id: string;
			name: string;
			categoryName: string | null;
			categoryColor: string;
			focusLevel: FocusLevel;
			defaultEstimatedMinutes: number | null;
		}>;
		categories: Array<{
			id: string;
			name: string;
			color: string;
		}>;
		onClose: () => void;
	}

	let {
		open = $bindable(),
		initialMode = 'TODO',
		tomorrowStr,
		activities,
		categories,
		onClose
	}: Props = $props();
</script>

<PlanItemDialog
	bind:open
	defaultDate={tomorrowStr}
	defaultMode={initialMode}
	lockDate
	durationFieldName="estimatedMinutes"
	formActions={{
		createTodo: '?/createTomorrowTodo',
		createPlan: '?/createTomorrowPlan'
	}}
	dialogTitle={m.tomorrow_quick_add_title()}
	dialogDescription={m.tomorrow_quick_add_desc({ date: tomorrowStr })}
	submitLabel={m.tomorrow_add_btn()}
	notesPlaceholder={m.tomorrow_quick_add_notes_placeholder()}
	toasts={{
		todoCreated: m.tomorrow_quick_add_todo_toast(),
		blockCreated: m.tomorrow_quick_add_block_toast(),
		eventCreated: m.tomorrow_quick_add_event_toast(),
		saveError: m.tomorrow_quick_add_error()
	}}
	{activities}
	{categories}
	{onClose}
/>
