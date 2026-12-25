<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import Timer from '@lucide/svelte/icons/timer';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import { toast } from 'svelte-sonner';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { timerAlerts } from '#lib/client/timer-alerts.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	async function handleToggleNotifications(checked: boolean) {
		const ok = await timerAlerts.setNotificationsEnabled(checked);
		if (checked && !ok) {
			toast.error(m.settings_pomodoro_notif_denied_toast());
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<Timer class="size-4" />
			{m.settings_pomodoro_title()}
		</Card.Title>
		<Card.Description>{m.settings_pomodoro_desc()}</Card.Description>
	</Card.Header>
	<Card.Content class="space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="space-y-0.5">
				<Label for="pomo-sound-switch" class="flex items-center gap-2 text-sm font-medium">
					<Volume2 class="size-3.5 text-muted-foreground" />
					{m.settings_pomodoro_sound_label()}
				</Label>
				<p class="text-xs text-muted-foreground">{m.settings_pomodoro_sound_desc()}</p>
			</div>
			<div class="flex items-center gap-2">
				<Button
					type="button"
					variant="outline"
					size="xs"
					onclick={() => timerAlerts.playChime('work_done', true)}
				>
					{m.settings_pomodoro_test_sound()}
				</Button>
				<Switch
					id="pomo-sound-switch"
					checked={timerAlerts.soundEnabled}
					onCheckedChange={(v) => timerAlerts.setSoundEnabled(Boolean(v))}
				/>
			</div>
		</div>

		<Separator />

		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="space-y-0.5">
				<Label for="pomo-notif-switch" class="flex items-center gap-2 text-sm font-medium">
					<Bell class="size-3.5 text-muted-foreground" />
					{m.settings_pomodoro_notif_label()}
				</Label>
				<p class="text-xs text-muted-foreground">
					{#if timerAlerts.notificationPermission === 'unsupported'}
						{m.settings_pomodoro_notif_unsupported()}
					{:else if timerAlerts.notificationPermission === 'denied'}
						{m.settings_pomodoro_notif_blocked()}
					{:else}
						{m.settings_pomodoro_notif_desc()}
					{/if}
				</p>
			</div>
			<Switch
				id="pomo-notif-switch"
				checked={timerAlerts.notificationsEnabled}
				disabled={timerAlerts.notificationPermission === 'unsupported' ||
					timerAlerts.notificationPermission === 'denied'}
				onCheckedChange={(v) => void handleToggleNotifications(Boolean(v))}
			/>
		</div>

		<Separator />

		<div class="grid gap-3 sm:grid-cols-3">
			<div class="space-y-1.5">
				<Label for="pomo-short-break">{m.settings_pomodoro_short_break_label()}</Label>
				<Input
					id="pomo-short-break"
					type="number"
					min={1}
					max={30}
					value={timerAlerts.shortBreakMinutes}
					onchange={(e) =>
						timerAlerts.setShortBreakMinutes(Number((e.currentTarget as HTMLInputElement).value))}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="pomo-long-break">{m.settings_pomodoro_long_break_label()}</Label>
				<Input
					id="pomo-long-break"
					type="number"
					min={5}
					max={60}
					value={timerAlerts.longBreakMinutes}
					onchange={(e) =>
						timerAlerts.setLongBreakMinutes(Number((e.currentTarget as HTMLInputElement).value))}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="pomo-cycles">{m.settings_pomodoro_cycles_label()}</Label>
				<Input
					id="pomo-cycles"
					type="number"
					min={2}
					max={8}
					value={timerAlerts.cyclesBeforeLongBreak}
					onchange={(e) =>
						timerAlerts.setCyclesBeforeLongBreak(
							Number((e.currentTarget as HTMLInputElement).value)
						)}
				/>
			</div>
		</div>
	</Card.Content>
</Card.Root>
