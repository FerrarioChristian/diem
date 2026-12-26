import { createSubscriber } from 'svelte/reactivity';

/**
 * Single shared reactive clock for the entire app:
 * - `nowMs`: 1-second tick for live running timers (auto-starts/stops via subscriber).
 * - `minuteMs`: 1-minute boundary tick for Today's live budget & "Up Next" (no 1Hz churn).
 */
class LiveClock {
	#subscribeSeconds = createSubscriber((update) => {
		const id = setInterval(update, 1000);
		const onVisibilityChange = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
				update();
			}
		};
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', onVisibilityChange);
		}
		return () => {
			clearInterval(id);
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', onVisibilityChange);
			}
		};
	});

	#subscribeMinutes = createSubscriber((update) => {
		let intervalId: ReturnType<typeof setInterval> | null = null;
		const delayToNextMinute = Math.max(1000, 60_000 - (Date.now() % 60_000) + 50);
		const timeoutId = setTimeout(() => {
			update();
			intervalId = setInterval(update, 60_000);
		}, delayToNextMinute);

		const onVisibilityChange = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
				update();
			}
		};
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', onVisibilityChange);
		}
		return () => {
			clearTimeout(timeoutId);
			if (intervalId !== null) clearInterval(intervalId);
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', onVisibilityChange);
			}
		};
	});

	get nowMs(): number {
		this.#subscribeSeconds();
		return Date.now();
	}

	get minuteMs(): number {
		this.#subscribeMinutes();
		return Date.now();
	}
}

export const liveClock = new LiveClock();
