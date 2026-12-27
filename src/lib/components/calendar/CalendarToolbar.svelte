<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Search from '@lucide/svelte/icons/search';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import ShortcutHint from '#lib/components/shared/ShortcutHint.svelte';
	import { useShortcuts } from '#lib/stores/commands.svelte.js';
	import { formatHotkeyInline } from '#lib/shortcuts/format.js';
	import { SHORTCUT_DEFS } from '#lib/shortcuts/registry.js';
	import { getCategoryColor } from '#lib/ui/colors.js';
	import { formatCalendarPeriodLabel } from '#lib/utils/i18n.js';
	import type { CalendarTypeFilter } from './calendar-layout.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		view: 'month' | 'week';
		periodLabel: string;
		prevDate: string;
		nextDate: string;
		todayStr: string;
		anchorDate: string;
		categories: Array<{ id: string; name: string; color: string }>;
		searchQuery: string;
		selectedType: CalendarTypeFilter;
		selectedCategoryId: string;
		showRoutines: boolean;
		onResetFilters: () => void;
	}

	let {
		view,
		periodLabel,
		prevDate,
		nextDate,
		todayStr,
		anchorDate,
		categories,
		searchQuery = $bindable(),
		selectedType = $bindable(),
		selectedCategoryId = $bindable(),
		showRoutines = $bindable(),
		onResetFilters
	}: Props = $props();

	let categoryOptions = $derived<ComboboxOption[]>([
		{ value: 'all', label: m.common_all_categories() },
		...categories.map((c) => ({
			value: c.id,
			label: c.name,
			dotClass: getCategoryColor(c.color).dotClass
		}))
	]);

	let localizedPeriodLabel = $derived(formatCalendarPeriodLabel(view, anchorDate) || periodLabel);

	let typeLabel = $derived(
		selectedType === 'all'
			? m.calendar_filter_all_types()
			: selectedType === 'WORK'
				? m.calendar_filter_work()
				: selectedType === 'ROUTINE'
					? m.calendar_filter_routines()
					: m.calendar_filter_events()
	);

	let searchInputEl = $state<HTMLInputElement | null>(null);
	let searchFocused = $state(false);
	let ignoreNextSlash = false;

	useShortcuts({
		'page.focusSearch': () => {
			ignoreNextSlash = true;
			requestAnimationFrame(() => {
				searchInputEl?.focus();
				searchInputEl?.select();
				setTimeout(() => {
					ignoreNextSlash = false;
				}, 50);
			});
		}
	});

	function handleSearchInput(event: Event) {
		if (!ignoreNextSlash) return;
		ignoreNextSlash = false;
		const input = event.currentTarget as HTMLInputElement;
		if (input.value === '/') {
			searchQuery = '';
			input.value = '';
		}
	}

	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (searchQuery.length > 0) {
				searchQuery = '';
			} else {
				searchInputEl?.blur();
			}
		}
	}

	const prevHint = formatHotkeyInline(SHORTCUT_DEFS['calendar.prev'].hotkey, false);
	const nextHint = formatHotkeyInline(SHORTCUT_DEFS['calendar.next'].hotkey, false);
	const todayHint = formatHotkeyInline(SHORTCUT_DEFS['calendar.today'].hotkey, false);
	const weekHint = formatHotkeyInline(SHORTCUT_DEFS['calendar.viewWeek'].hotkey, false);
	const monthHint = formatHotkeyInline(SHORTCUT_DEFS['calendar.viewMonth'].hotkey, false);

	let hasActiveFilters = $derived(
		searchQuery.trim() !== '' ||
			selectedType !== 'all' ||
			selectedCategoryId !== 'all' ||
			!showRoutines
	);
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
	<div class="flex flex-wrap items-center gap-2">
		<div class="relative w-44 sm:w-52">
			<Search
				class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				bind:ref={searchInputEl}
				bind:value={searchQuery}
				placeholder={m.calendar_filter_placeholder()}
				class="h-8 pr-8 pl-8 text-sm"
				aria-label={m.calendar_filter_placeholder()}
				onfocus={() => (searchFocused = true)}
				onblur={() => (searchFocused = false)}
				oninput={handleSearchInput}
				onkeydown={handleSearchKeydown}
			/>
			{#if !searchFocused && searchQuery.length === 0}
				<ShortcutHint
					id="page.focusSearch"
					variant="kbd"
					class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
				/>
			{/if}
		</div>

		<Select.Root type="single" bind:value={selectedType}>
			<Select.Trigger class="min-w-30" aria-label={m.filter_by_type()}>
				<span data-slot="select-value">{typeLabel}</span>
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					<Select.Item value="all" label={m.calendar_filter_all_types()} />
					<Select.Item value="WORK" label={m.calendar_filter_work()} />
					<Select.Item value="ROUTINE" label={m.calendar_filter_routines()} />
					<Select.Item value="EVENT" label={m.calendar_filter_events()} />
				</Select.Group>
			</Select.Content>
		</Select.Root>

		{#if categories.length > 0}
			<Combobox
				bind:value={selectedCategoryId}
				options={categoryOptions}
				placeholder={m.common_all_categories()}
				searchPlaceholder={m.filter_search_categories()}
				class="h-8 min-w-34"
				ariaLabel={m.filter_by_category()}
			/>
		{/if}

		<label
			class="flex h-8 cursor-pointer items-center gap-2 px-1 text-sm select-none"
			title={m.calendar_toggle_routines_tooltip()}
		>
			<Switch bind:checked={showRoutines} aria-label={m.calendar_show_routines()} />
			<span class="text-muted-foreground">{m.calendar_show_routines()}</span>
		</label>

		{#if hasActiveFilters}
			<Button variant="ghost" size="xs" onclick={onResetFilters}>
				<RotateCcw class="size-3" />
				{m.common_reset()}
			</Button>
		{/if}
	</div>

	<div class="flex flex-wrap items-center gap-2">
		<h2 class="mr-1 text-base font-semibold tracking-tight">{localizedPeriodLabel}</h2>

		<div class="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
			<Button
				href="/calendar?view=week&date={anchorDate}"
				size="xs"
				variant={view === 'week' ? 'default' : 'ghost'}
				title={`${m.shortcut_calendar_view_week()} (${weekHint})`}
			>
				{m.calendar_view_week()}
			</Button>
			<Button
				href="/calendar?view=month&date={anchorDate}"
				size="xs"
				variant={view === 'month' ? 'default' : 'ghost'}
				title={`${m.shortcut_calendar_view_month()} (${monthHint})`}
			>
				{m.calendar_view_month()}
			</Button>
		</div>

		<Button
			href="/calendar?view={view}&date={todayStr}"
			variant="outline"
			size="sm"
			title={`${m.shortcut_calendar_today()} (${todayHint})`}
		>
			{m.common_today()}
		</Button>

		<div class="flex items-center gap-1">
			<Button
				href="/calendar?view={view}&date={prevDate}"
				variant="outline"
				size="icon-sm"
				title={`${m.shortcut_calendar_prev()} (${prevHint})`}
				aria-label={m.common_nav_previous()}
			>
				<ChevronLeft class="size-4" />
			</Button>
			<Button
				href="/calendar?view={view}&date={nextDate}"
				variant="outline"
				size="icon-sm"
				title={`${m.shortcut_calendar_next()} (${nextHint})`}
				aria-label={m.common_nav_next()}
			>
				<ChevronRight class="size-4" />
			</Button>
		</div>
	</div>
</div>
