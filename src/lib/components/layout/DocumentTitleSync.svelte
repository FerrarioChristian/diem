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

	// Capture the page's natural <svelte:head> title after each route navigation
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

		// 1. Active countdown session (running or completed)
		const runningPomo =
			timerDialog.activeCountdownSessions.find((s) => s.segmentStartedAt !== null) ??
			timerDialog.activeCountdownSessions[0];
		if (runningPomo) {
			const snap = timerDialog.getSnapshotForSession(runningPomo, liveClock.nowMs);
			const prefix = snap.remainingSeconds > 0 ? formatMinSec(snap.remainingSeconds) : '00:00';
			return `${prefix} · ${runningPomo.activityName} — ${appName}`;
		}

		// 2. Active client-side Pomodoro break
		if (timerDialog.breakState) {
			const rem = timerDialog.breakRemainingSeconds;
			const label =
				timerDialog.breakState.kind === 'long'
					? m.pomodoro_break_long_label()
					: m.pomodoro_break_short_label();
			return `${formatMinSec(rem)} · ${label} — ${appName}`;
		}

		// 3. Active routine countdown
		const runningRoutine = routineTimer.activeTimers.find((rt) => rt.segmentStartedAt !== null);
		if (runningRoutine) {
			if (runningRoutine.mode === 'countdown') {
				const rem = routineTimer.getRemainingSeconds(runningRoutine);
				return `${formatMinSec(rem)} · ${runningRoutine.routineName} — ${appName}`;
			}
			const elapsed = routineTimer.getElapsedSeconds(runningRoutine);
			return `${formatClock(elapsed)} · ${runningRoutine.routineName} — ${appName}`;
		}

		// 4. Active stopwatch session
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
