import { createSubscriber } from 'svelte/reactivity';

/**
 * Single shared 1-second reactive clock for the entire app.
 * Automatically starts one interval only while at least one active timer reads `nowMs`,
 * and tears it down the instant nothing is observing it.
 */
class LiveClock {
	#subscribe = createSubscriber((update) => {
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

	get nowMs(): number {
		this.#subscribe();
		return Date.now();
	}
}

export const liveClock = new LiveClock();
