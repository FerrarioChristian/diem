<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import AppSidebar from '#lib/components/layout/AppSidebar.svelte';
	import DocumentTitleSync from '#lib/components/layout/DocumentTitleSync.svelte';
	import TopHeader from '#lib/components/layout/TopHeader.svelte';
	import PomodoroOverlay from '#lib/components/layout/PomodoroOverlay.svelte';
	import RoutineTimerDialog from '#lib/components/routines/RoutineTimerDialog.svelte';
	import FocusConflictDialog from '#lib/components/layout/FocusConflictDialog.svelte';
	import StartSessionDialog from '#lib/components/layout/StartSessionDialog.svelte';
	import SessionWrapUpDialog from '#lib/components/layout/SessionWrapUpDialog.svelte';
	import KeyboardShortcutsProvider from '#lib/components/layout/KeyboardShortcutsProvider.svelte';
	import CommandPalette from '#lib/components/layout/CommandPalette.svelte';
	import AiAssistantSheet from '#lib/components/ai/AiAssistantSheet.svelte';
	import ShortcutsCheatsheetDialog from '#lib/components/layout/ShortcutsCheatsheetDialog.svelte';
	import { createAiAssistantContext } from '#lib/stores/ai-assistant.svelte.js';
	import type { LayoutProps } from './$types';

	const STALE_TAB_REFRESH_MS = 30_000;

	let { data, children }: LayoutProps = $props();

	const aiAssistant = createAiAssistantContext((() => data.aiSettings)());

	$effect(() => {
		aiAssistant.hydrateSettings(data.aiSettings);
	});

	$effect(() => {
		let hiddenAtMs: number | null = null;

		function handleVisibilityChange() {
			if (document.visibilityState === 'hidden') {
				hiddenAtMs = Date.now();
				return;
			}
			if (hiddenAtMs !== null && Date.now() - hiddenAtMs >= STALE_TAB_REFRESH_MS) {
				void invalidateAll();
			}
			hiddenAtMs = null;
		}

		document.addEventListener('visibilitychange', handleVisibilityChange);
		return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
	});
</script>

<Sidebar.Provider open={data.sidebarOpen} class="h-svh overflow-hidden">
	<KeyboardShortcutsProvider />
	<AppSidebar user={data.user} dueRoutinesCount={data.dueRoutinesCount} />
	<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-sidebar">
		<TopHeader activeSessions={data.activeSessions} />
		<Sidebar.Inset
			class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background md:mr-2 md:mb-2 md:rounded-2xl md:border md:border-border/60 md:shadow-sm"
		>
			<div class="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 md:px-8 md:py-7">
				{@render children()}
			</div>
		</Sidebar.Inset>
	</div>
</Sidebar.Provider>

<CommandPalette activities={data.quickJumpActivities} routines={data.quickJumpRoutines} />
<DocumentTitleSync />
<AiAssistantSheet />
<ShortcutsCheatsheetDialog />
<PomodoroOverlay />
<RoutineTimerDialog />
<StartSessionDialog />
<FocusConflictDialog />
<SessionWrapUpDialog />
