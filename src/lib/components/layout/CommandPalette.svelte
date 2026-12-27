<script lang="ts">
	import { goto } from '$app/navigation';
	import { toggleMode } from 'mode-watcher';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Sunrise from '@lucide/svelte/icons/sunrise';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import BarChart3 from '@lucide/svelte/icons/bar-chart-3';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Target from '@lucide/svelte/icons/target';
	import Tags from '@lucide/svelte/icons/tags';
	import Play from '@lucide/svelte/icons/play';
	import SunMoon from '@lucide/svelte/icons/sun-moon';
	import PanelLeft from '@lucide/svelte/icons/panel-left';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import Zap from '@lucide/svelte/icons/zap';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import * as Command from '#lib/components/ui/command/index.js';
	import CategoryIcon from '#lib/components/shared/CategoryIcon.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { commandRegistry } from '#lib/stores/commands.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import { useAiAssistant } from '#lib/stores/ai-assistant.svelte.js';
	import { fuzzyCommandFilter } from '#lib/utils/fuzzy.js';

	const aiAssistant = useAiAssistant();
	const AI_FALLBACK_VALUE = '__ai_fallback__';

	function paletteFilter(value: string, query: string, keywords?: string[]): number {
		if (value === AI_FALLBACK_VALUE) return 0.01;
		return fuzzyCommandFilter(value, query, keywords);
	}
	import type { ShortcutId } from '#lib/shortcuts/registry.js';
	import type { FocusLevel } from '#lib/domain/focus.js';
	import * as m from '#lib/paraglide/messages.js';

	export interface QuickJumpActivity {
		id: string;
		name: string;
		focusLevel: FocusLevel;
		categoryName: string | null;
		categoryIcon: string | null;
	}

	export interface QuickJumpRoutine {
		id: string;
		name: string;
		categoryName: string | null;
		categoryIcon: string | null;
	}

	interface Props {
		activities: QuickJumpActivity[];
		routines: QuickJumpRoutine[];
	}

	let { activities, routines }: Props = $props();
	let search = $state('');

	$effect(() => {
		if (!commandRegistry.paletteOpen) {
			search = '';
		}
	});

	const navItems = $derived<
		Array<{ id: ShortcutId; label: string; href: string; icon: typeof LayoutDashboard }>
	>([
		{ id: 'nav.today', label: m.nav_dashboard(), href: '/', icon: LayoutDashboard },
		{ id: 'nav.tomorrow', label: m.nav_tomorrow(), href: '/tomorrow', icon: Sunrise },
		{ id: 'nav.calendar', label: m.nav_calendar(), href: '/calendar', icon: CalendarDays },
		{ id: 'nav.stats', label: m.nav_stats(), href: '/stats', icon: BarChart3 },
		{ id: 'nav.activities', label: m.nav_activities(), href: '/activities', icon: ListChecks },
		{ id: 'nav.routines', label: m.nav_routines(), href: '/routines', icon: Repeat },
		{ id: 'nav.goals', label: m.nav_goals(), href: '/goals', icon: Target },
		{ id: 'nav.categories', label: m.nav_categories(), href: '/categories', icon: Tags }
	]);

	const pageActions = $derived(
		commandRegistry.paletteOpen
			? commandRegistry.listActivePaletteCommands(['selection', 'page'])
			: []
	);

	function runAndClose(action: () => void | Promise<void>) {
		commandRegistry.closePalette();
		queueMicrotask(() => {
			void action();
		});
	}

	const trimmedSearch = $derived(search.trim());

	function handleInputKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && event.shiftKey && trimmedSearch.length > 0) {
			event.preventDefault();
			event.stopPropagation();
			const prompt = trimmedSearch;
			runAndClose(() => aiAssistant.submitCommandFromPalette(prompt));
		}
	}
</script>

<Command.Dialog
	bind:open={commandRegistry.paletteOpen}
	title={m.palette_title()}
	description={m.palette_description()}
	filter={paletteFilter}
>
	<Command.Input
		bind:value={search}
		placeholder={m.palette_placeholder()}
		onkeydown={handleInputKeydown}
	/>
	<Command.List>
		<Command.Empty>{m.palette_empty()}</Command.Empty>

		{#if pageActions.length > 0}
			<Command.Group heading={m.palette_group_page_actions()}>
				{#each pageActions as cmd (cmd.id)}
					<Command.Item
						value={`action-${cmd.id} ${cmd.label}`}
						onSelect={() => runAndClose(cmd.run)}
					>
						<Zap class="size-4 text-muted-foreground" />
						<span class="truncate">{cmd.label}</span>
						<Command.Shortcut>
							<ShortcutHint id={cmd.id} variant="command" />
						</Command.Shortcut>
					</Command.Item>
				{/each}
			</Command.Group>
			<Command.Separator />
		{/if}

		<Command.Group heading={m.palette_group_navigation()}>
			{#each navItems as item (item.id)}
				{@const Icon = item.icon}
				<Command.Item
					value={`nav ${item.label} ${item.href}`}
					onSelect={() => runAndClose(() => goto(item.href))}
				>
					<Icon class="size-4 text-muted-foreground" />
					<span>{item.label}</span>
					<Command.Shortcut>
						<ShortcutHint id={item.id} variant="command" />
					</Command.Shortcut>
				</Command.Item>
			{/each}
		</Command.Group>

		{#if activities.length > 0}
			<Command.Separator />
			<Command.Group heading={m.palette_group_activities()}>
				{#each activities as activity (activity.id)}
					<Command.Item
						value={`activity ${activity.name} ${activity.categoryName ?? ''}`}
						onSelect={() => runAndClose(() => goto(`/activities/${activity.id}`))}
					>
						<CategoryIcon icon={activity.categoryIcon} class="size-4 text-muted-foreground" />
						<span class="truncate">{activity.name}</span>
						{#if activity.categoryName}
							<span class="ml-auto text-xs text-muted-foreground">{activity.categoryName}</span>
						{/if}
					</Command.Item>
					<Command.Item
						value={`start timer ${activity.name} ${activity.categoryName ?? ''}`}
						onSelect={() =>
							runAndClose(() =>
								timerFlow.requestStart({
									activityId: activity.id,
									activityName: activity.name,
									focusLevel: activity.focusLevel
								})
							)}
					>
						<Play class="size-4 text-muted-foreground" />
						<span class="truncate">{m.palette_start_timer()}: {activity.name}</span>
					</Command.Item>
				{/each}
			</Command.Group>
		{/if}

		{#if routines.length > 0}
			<Command.Separator />
			<Command.Group heading={m.palette_group_routines()}>
				{#each routines as routine (routine.id)}
					<Command.Item
						value={`routine ${routine.name} ${routine.categoryName ?? ''}`}
						onSelect={() => runAndClose(() => goto(`/routines/${routine.id}`))}
					>
						<Repeat class="size-4 text-muted-foreground" />
						<span class="truncate">{routine.name}</span>
						{#if routine.categoryName}
							<span class="ml-auto text-xs text-muted-foreground">{routine.categoryName}</span>
						{/if}
					</Command.Item>
				{/each}
			</Command.Group>
		{/if}

		<Command.Separator />
		<Command.Group heading={m.palette_group_preferences()}>
			<Command.Item
				value={`pref ${m.common_theme_toggle()} dark light mode`}
				onSelect={() => runAndClose(() => toggleMode())}
			>
				<SunMoon class="size-4 text-muted-foreground" />
				<span>{m.common_theme_toggle()}</span>
			</Command.Item>
			<Command.Item
				value={`pref ${m.shortcut_general_toggle_sidebar()}`}
				onSelect={() =>
					runAndClose(() => {
						commandRegistry.execute('general.toggleSidebar');
					})}
			>
				<PanelLeft class="size-4 text-muted-foreground" />
				<span>{m.shortcut_general_toggle_sidebar()}</span>
				<Command.Shortcut>
					<ShortcutHint id="general.toggleSidebar" variant="command" />
				</Command.Shortcut>
			</Command.Item>
			<Command.Item
				value={`pref ${m.shortcut_general_cheatsheet()} help ?`}
				onSelect={() => runAndClose(() => commandRegistry.openCheatsheet())}
			>
				<Keyboard class="size-4 text-muted-foreground" />
				<span>{m.shortcut_general_cheatsheet()}</span>
				<Command.Shortcut>
					<ShortcutHint id="general.cheatsheet" variant="command" />
				</Command.Shortcut>
			</Command.Item>
		</Command.Group>

		{#if trimmedSearch.length > 0}
			<Command.Separator forceMount />
			<Command.Group heading={m.ai_assistant_title()} forceMount>
				<Command.Item
					value={AI_FALLBACK_VALUE}
					forceMount
					onSelect={() => {
						const prompt = trimmedSearch;
						runAndClose(() => aiAssistant.submitCommandFromPalette(prompt));
					}}
				>
					<Sparkles class="size-4 text-primary" />
					<span class="truncate">{m.palette_ask_ai({ prompt: trimmedSearch })}</span>
					<Command.Shortcut>⇧↵</Command.Shortcut>
				</Command.Item>
			</Command.Group>
		{/if}
	</Command.List>
</Command.Dialog>
