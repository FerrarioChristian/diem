<script lang="ts">
	import { tick } from 'svelte';
	import { getLocalTimeZone, parseDate, today, type DateValue } from '@internationalized/date';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import X from '@lucide/svelte/icons/x';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import { getIntlLocale } from '#lib/utils/i18n.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		value: string;
		name?: string;
		id?: string;
		placeholder?: string;
		clearable?: boolean;
		disabled?: boolean;
		class?: string;
		ariaLabel?: string;
		triggerRef?: HTMLButtonElement | null;
		onValueChange?: (next: string) => void;
	}

	let {
		value = $bindable(''),
		name,
		id,
		placeholder = m.common_pick_date(),
		clearable = true,
		disabled = false,
		class: className = '',
		ariaLabel,
		triggerRef = $bindable(null),
		onValueChange
	}: Props = $props();

	let open = $state(false);

	let dateValue = $derived.by<DateValue | undefined>(() => {
		if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
		try {
			return parseDate(value);
		} catch {
			return undefined;
		}
	});

	let formattedLabel = $derived.by(() => {
		if (!dateValue) return '';
		try {
			const d = dateValue.toDate(getLocalTimeZone());
			return new Intl.DateTimeFormat(getIntlLocale(), {
				month: 'short',
				day: 'numeric',
				year: 'numeric'
			}).format(d);
		} catch {
			return value;
		}
	});

	function setDateString(next: string) {
		value = next;
		onValueChange?.(next);
		open = false;
		tick().then(() => triggerRef?.focus());
	}

	function handleCalendarChange(next: DateValue | undefined) {
		if (!next) {
			if (clearable) setDateString('');
			return;
		}
		setDateString(next.toString());
	}

	function selectToday() {
		setDateString(today(getLocalTimeZone()).toString());
	}

	function selectTomorrow() {
		setDateString(today(getLocalTimeZone()).add({ days: 1 }).toString());
	}
</script>

{#if name}
	<input type="hidden" {name} {value} />
{/if}

<Popover.Root bind:open>
	<div class={cn('relative inline-flex items-center', className)}>
		<Popover.Trigger bind:ref={triggerRef}>
			{#snippet child({ props })}
				<Button
					{...props}
					{id}
					{disabled}
					variant="outline"
					aria-label={ariaLabel}
					onkeydown={(e) => {
						if (!disabled && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
							e.preventDefault();
							open = true;
						}
					}}
					class={cn(
						'w-full justify-between border-transparent bg-input/50 font-normal hover:bg-input/70 dark:bg-input/50 dark:hover:bg-input/70',
						clearable && value && 'pr-8',
						!value && 'text-muted-foreground'
					)}
				>
					<span class="flex min-w-0 items-center gap-2 truncate">
						<CalendarIcon class="size-4 shrink-0 text-muted-foreground" />
						<span class="truncate">{formattedLabel || placeholder}</span>
					</span>
				</Button>
			{/snippet}
		</Popover.Trigger>
		{#if clearable && value && !disabled}
			<button
				type="button"
				onclick={() => {
					value = '';
					onValueChange?.('');
				}}
				class="absolute right-2 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
				aria-label={m.picker_clear_date()}
			>
				<X class="size-3.5" />
			</button>
		{/if}
	</div>

	<Popover.Content align="start" class="w-auto p-0">
		<Calendar
			type="single"
			value={dateValue}
			onValueChange={handleCalendarChange}
			captionLayout="dropdown"
			locale={getIntlLocale()}
			weekStartsOn={1}
		/>
		<div class="flex items-center justify-between gap-1 border-t px-3 py-2">
			<div class="flex items-center gap-1">
				<Button type="button" variant="ghost" size="xs" onclick={selectToday}>
					{m.common_today()}
				</Button>
				<Button type="button" variant="ghost" size="xs" onclick={selectTomorrow}>
					{m.nav_tomorrow()}
				</Button>
			</div>
			{#if clearable && value}
				<Button type="button" variant="ghost" size="xs" onclick={() => setDateString('')}>
					{m.common_clear()}
				</Button>
			{/if}
		</div>
	</Popover.Content>
</Popover.Root>
