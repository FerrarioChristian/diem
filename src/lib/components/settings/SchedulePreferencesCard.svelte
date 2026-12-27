<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Clock from '@lucide/svelte/icons/clock';
	import { toast } from 'svelte-sonner';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import Combobox, { type ComboboxOption } from '#lib/components/shared/Combobox.svelte';
	import TimePicker from '#lib/components/shared/TimePicker.svelte';
	import { computeDayRolloverMinutes } from '#lib/domain/day-cycle.js';
	import { formatDuration } from '#lib/utils/duration.js';
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		currentTimezone: string;
		currentWakeTime: string;
		currentBedTime: string;
		currentSleepTargetMinutes: number;
	}

	let { currentTimezone, currentWakeTime, currentBedTime, currentSleepTargetMinutes }: Props =
		$props();

	let timezone = $derived(currentTimezone);
	let wakeTime = $derived(currentWakeTime);
	let bedTime = $derived(currentBedTime);
	let targetHours = $derived(Math.floor(currentSleepTargetMinutes / 60));
	let targetMinutes = $derived(currentSleepTargetMinutes % 60);
	let saving = $state(false);

	const FALLBACK_TIMEZONES = [
		'UTC',
		'Europe/Rome',
		'Europe/London',
		'Europe/Paris',
		'Europe/Berlin',
		'Europe/Madrid',
		'America/New_York',
		'America/Chicago',
		'America/Denver',
		'America/Los_Angeles',
		'Asia/Tokyo',
		'Asia/Singapore',
		'Australia/Sydney'
	];

	function getSupportedTimeZones(): string[] {
		try {
			if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
				const list = Intl.supportedValuesOf('timeZone');
				if (list.length > 0) return list;
			}
		} catch {
			// Fallback below
		}
		return FALLBACK_TIMEZONES;
	}

	const browserTimezone = $derived.by(() => {
		if (typeof Intl === 'undefined') return null;
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
		} catch {
			return null;
		}
	});

	const timezoneOptions = $derived.by<ComboboxOption[]>(() => {
		const raw = getSupportedTimeZones();
		const list = raw.includes(timezone) ? raw : [timezone, ...raw];
		return list.map((tz) => ({
			value: tz,
			label: tz.replaceAll('_', ' '),
			keywords: [tz, tz.replaceAll('/', ' '), tz.replaceAll('_', ' ')]
		}));
	});

	let totalTargetMins = $derived(Math.max(180, Math.min(960, targetHours * 60 + targetMinutes)));
	let defaultWakingMins = $derived(Math.max(60, 1440 - totalTargetMins));

	let overnightRolloverLabel = $derived.by(() => {
		const [wh, wm] = wakeTime.split(':').map(Number);
		const [bh, bm] = bedTime.split(':').map(Number);
		if (!Number.isFinite(wh) || !Number.isFinite(bh)) return null;
		if (bh * 60 + bm >= wh * 60 + wm) return null;
		const r = computeDayRolloverMinutes(wakeTime, bedTime);
		const hh = String(Math.floor(r / 60)).padStart(2, '0');
		const mm = String(r % 60).padStart(2, '0');
		return `${hh}:${mm}`;
	});

	let isDirty = $derived(
		timezone !== currentTimezone ||
			wakeTime !== currentWakeTime ||
			bedTime !== currentBedTime ||
			totalTargetMins !== currentSleepTargetMinutes
	);

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (saving || !isDirty) return;
		saving = true;
		try {
			const res = await fetch('/api/user/schedule', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					timezone,
					wakeTime,
					bedTime,
					sleepTargetMinutes: totalTargetMins
				})
			});
			if (res.ok) {
				toast.success(m.settings_schedule_saved_toast());
				await invalidateAll();
			} else {
				const err = await res.json().catch(() => ({}));
				toast.error(String(err.error ?? m.schedule_save_error()));
			}
		} finally {
			saving = false;
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<Clock class="size-4" />
			{m.settings_schedule_title()}
		</Card.Title>
		<Card.Description>{m.settings_schedule_desc()}</Card.Description>
	</Card.Header>
	<Card.Content>
		<form onsubmit={handleSubmit} class="space-y-4">
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<Label for="settings-timezone">{m.settings_timezone()}</Label>
					{#if browserTimezone && browserTimezone !== timezone}
						<Button
							type="button"
							variant="ghost"
							size="xs"
							onclick={() => (timezone = browserTimezone)}
						>
							{m.settings_timezone_use_browser({ tz: browserTimezone })}
						</Button>
					{/if}
				</div>
				<Combobox
					id="settings-timezone"
					bind:value={timezone}
					options={timezoneOptions}
					searchPlaceholder={m.settings_timezone_search()}
					ariaLabel={m.settings_timezone()}
					class="w-full sm:w-80"
				/>
			</div>

			<Separator />

			<div class="grid gap-3 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="settings-sched-wake">{m.schedule_typical_wake()}</Label>
					<TimePicker
						id="settings-sched-wake"
						bind:value={wakeTime}
						clearable={false}
						class="w-full"
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="settings-sched-bed">{m.schedule_typical_bed()}</Label>
					<TimePicker
						id="settings-sched-bed"
						bind:value={bedTime}
						clearable={false}
						class="w-full"
					/>
				</div>
			</div>

			<div class="grid gap-3 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="settings-sched-sh">
						{m.schedule_target_hours({ label: m.sleep_target() })}
					</Label>
					<Input
						id="settings-sched-sh"
						type="number"
						min={3}
						max={14}
						required
						bind:value={targetHours}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="settings-sched-sm">
						{m.schedule_target_min({ label: m.sleep_target() })}
					</Label>
					<Input
						id="settings-sched-sm"
						type="number"
						min={0}
						max={55}
						step={5}
						required
						bind:value={targetMinutes}
					/>
				</div>
			</div>

			<div class="space-y-1.5 rounded-xl border bg-muted/25 px-3.5 py-2.5">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="text-sm text-muted-foreground">{m.schedule_waking_budget()}</span>
					<span class="font-mono text-sm font-semibold tabular-nums">
						{m.schedule_budget_summary({
							awake: formatDuration(defaultWakingMins * 60),
							sleep: formatDuration(totalTargetMins * 60)
						})}
					</span>
				</div>
				{#if overnightRolloverLabel}
					<p class="text-xs text-muted-foreground">
						{m.schedule_overnight_notice_pre()}
						<span class="font-mono font-medium text-foreground">{overnightRolloverLabel}</span>
						{m.schedule_overnight_notice_post()}
					</p>
				{/if}
			</div>

			<div class="flex justify-end">
				<Button type="submit" disabled={saving || !isDirty}>
					{m.common_save()}
				</Button>
			</div>
		</form>
	</Card.Content>
</Card.Root>
