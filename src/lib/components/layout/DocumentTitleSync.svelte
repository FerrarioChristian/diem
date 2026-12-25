<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { formatClock, formatMinSec } from '#lib/utils/duration.js';
	import { liveClock } from '#lib/stores/clock.svelte.js';
	import { routineTimer } from '#lib/stores/routine-timer.svelte.js';
	import { timerDialog } from '#lib/stores/timer-dialog.svelte.js';
	import { timerFlow } from '#lib/stores/timer-flow.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	let baseTitle = $state('');
	let lastAppliedTitle: string | null = null;

	$effect(() => {
		void page.url.pathname;
		void tick().then(() => {
			if (typeof document === 'undefined') return;
			if (document.title !== lastAppliedTitle) {
				baseTitle = document.title;
			}
		});
	});

	let liveTitle = $derived.by<string | null>(() => {
		const appName = m.app_name();

		// 1. Active Pomodoro break
		const activeBreak = timerDialog.activeBreaks[0];
		if (activeBreak) {
			const snap = timerDialog.getBreakSnapshotForMeta(activeBreak, liveClock.nowMs);
			const prefix = snap ? formatMinSec(snap.remainingSeconds) : '00:00';
			return `${prefix} · ${m.timer_break_label()} — ${appName}`;
		}

		// 2. Active countdown / Pomodoro session
		const runningCountdown =
			timerDialog.activeCountdownSessions.find((s) => s.segmentStartedAt !== null) ??
			timerDialog.activeCountdownSessions[0];
		if (runningCountdown) {
			const snap = timerDialog.getSnapshotForSession(runningCountdown, liveClock.nowMs);
			const prefix =
				snap.remainingSeconds > 0
					? snap.remainingSeconds >= 3600
						? formatClock(snap.remainingSeconds)
						: formatMinSec(snap.remainingSeconds)
					: '00:00';
			return `${prefix} · ${runningCountdown.activityName} — ${appName}`;
		}

		// 3. Running routine timer
		const runningRoutine = routineTimer.activeTimers.find((rt) => rt.segmentStartedAt !== null);
		if (runningRoutine) {
			if (runningRoutine.mode === 'countdown') {
				const rem = routineTimer.getRemainingSeconds(runningRoutine);
				const prefix = rem >= 3600 ? formatClock(rem) : formatMinSec(rem);
				return `${prefix} · ${runningRoutine.routineName} — ${appName}`;
			}
			const elapsed = routineTimer.getElapsedSeconds(runningRoutine);
			return `${formatClock(elapsed)} · ${runningRoutine.routineName} — ${appName}`;
		}

		// 4. Running stopwatch session
		const runningStopwatch = timerFlow.activeSessions.find((s) => s.segmentStartedAt !== null);
		if (runningStopwatch) {
			const snap = timerFlow.getSessionSnapshot(runningStopwatch, liveClock.nowMs);
			return `${formatClock(snap.elapsedSeconds)} · ${runningStopwatch.activityName} — ${appName}`;
		}

		return null;
	});

	$effect(() => {
		if (typeof document === 'undefined') return;
		if (liveTitle) {
			if (!baseTitle && document.title !== lastAppliedTitle) {
				baseTitle = document.title;
			}
			document.title = liveTitle;
			lastAppliedTitle = liveTitle;
		} else if (lastAppliedTitle !== null) {
			if (baseTitle) {
				document.title = baseTitle;
			}
			lastAppliedTitle = null;
		}
	});
</script>
