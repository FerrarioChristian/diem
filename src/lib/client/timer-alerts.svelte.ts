const STORAGE_KEY = 'diem:timer-alerts:v1';

export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

interface StoredAlertPrefs {
	soundEnabled?: boolean;
	notificationsEnabled?: boolean;
	shortBreakMinutes?: number;
	longBreakMinutes?: number;
	cyclesBeforeLongBreak?: number;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
	const num = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.max(min, Math.min(max, Math.round(num)));
}

function readNotificationPermission(): NotificationPermissionState {
	if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
	return Notification.permission;
}

function loadPrefs(): StoredAlertPrefs {
	if (typeof window === 'undefined') return {};
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as unknown;
		return parsed && typeof parsed === 'object' ? (parsed as StoredAlertPrefs) : {};
	} catch {
		return {};
	}
}

class TimerAlertsStore {
	soundEnabled = $state(true);
	notificationsEnabled = $state(false);
	notificationPermission = $state<NotificationPermissionState>('default');
	shortBreakMinutes = $state(5);
	longBreakMinutes = $state(15);
	cyclesBeforeLongBreak = $state(4);

	private hydrated = false;

	constructor() {
		this.hydrate();
	}

	private hydrate() {
		if (this.hydrated || typeof window === 'undefined') return;
		this.hydrated = true;
		const prefs = loadPrefs();
		this.soundEnabled = typeof prefs.soundEnabled === 'boolean' ? prefs.soundEnabled : true;
		this.shortBreakMinutes = clampInt(prefs.shortBreakMinutes, 5, 1, 30);
		this.longBreakMinutes = clampInt(prefs.longBreakMinutes, 15, 5, 60);
		this.cyclesBeforeLongBreak = clampInt(prefs.cyclesBeforeLongBreak, 4, 2, 8);
		this.notificationPermission = readNotificationPermission();
		this.notificationsEnabled =
			Boolean(prefs.notificationsEnabled) && this.notificationPermission === 'granted';
	}

	private persist() {
		if (typeof window === 'undefined') return;
		try {
			const payload: StoredAlertPrefs = {
				soundEnabled: this.soundEnabled,
				notificationsEnabled: this.notificationsEnabled,
				shortBreakMinutes: this.shortBreakMinutes,
				longBreakMinutes: this.longBreakMinutes,
				cyclesBeforeLongBreak: this.cyclesBeforeLongBreak
			};
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
		} catch {
			// Ignore storage quota / private mode failures
		}
	}

	refreshPermission() {
		this.notificationPermission = readNotificationPermission();
		if (this.notificationPermission !== 'granted' && this.notificationsEnabled) {
			this.notificationsEnabled = false;
			this.persist();
		}
	}

	setSoundEnabled(enabled: boolean) {
		this.soundEnabled = enabled;
		this.persist();
	}

	setShortBreakMinutes(minutes: number) {
		this.shortBreakMinutes = clampInt(minutes, 5, 1, 30);
		this.persist();
	}

	setLongBreakMinutes(minutes: number) {
		this.longBreakMinutes = clampInt(minutes, 15, 5, 60);
		this.persist();
	}

	setCyclesBeforeLongBreak(cycles: number) {
		this.cyclesBeforeLongBreak = clampInt(cycles, 4, 2, 8);
		this.persist();
	}

	async setNotificationsEnabled(enabled: boolean): Promise<boolean> {
		if (!enabled) {
			this.notificationsEnabled = false;
			this.persist();
			return true;
		}
		if (typeof window === 'undefined' || !('Notification' in window)) {
			this.notificationPermission = 'unsupported';
			this.notificationsEnabled = false;
			return false;
		}
		let perm = Notification.permission;
		if (perm === 'default') {
			try {
				perm = await Notification.requestPermission();
			} catch {
				perm = 'denied';
			}
		}
		this.notificationPermission = perm;
		this.notificationsEnabled = perm === 'granted';
		this.persist();
		return this.notificationsEnabled;
	}

	/**
	 * Synthesizes a soft two-tone chime using the browser's Web Audio API.
	 * Requires no bundled audio files and fails silently if autoplay is blocked.
	 */
	playChime(kind: 'work_done' | 'break_done' = 'work_done', force = false) {
		if (!force && !this.soundEnabled) return;
		if (typeof window === 'undefined') return;
		const AudioCtx =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtx) return;

		try {
			const ctx = new AudioCtx();
			const now = ctx.currentTime;
			const notes = kind === 'work_done' ? [523.25, 659.25, 783.99] : [659.25, 523.25];

			notes.forEach((freq, idx) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				const start = now + idx * 0.14;
				const end = start + 0.36;
				osc.type = 'sine';
				osc.frequency.setValueAtTime(freq, start);
				gain.gain.setValueAtTime(0.0001, start);
				gain.gain.exponentialRampToValueAtTime(0.14, start + 0.025);
				gain.gain.exponentialRampToValueAtTime(0.0001, end);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(start);
				osc.stop(end + 0.02);
			});

			const totalMs = (notes.length * 0.14 + 0.45) * 1000;
			setTimeout(() => {
				void ctx.close().catch(() => {});
			}, totalMs);
		} catch {
			// Ignore Web Audio errors when autoplay is restricted
		}
	}

	sendNotification(title: string, body: string, tag = 'diem-pomodoro') {
		if (!this.notificationsEnabled) return;
		if (typeof window === 'undefined' || !('Notification' in window)) return;
		if (Notification.permission !== 'granted') return;

		try {
			const n = new Notification(title, { body, tag });
			n.onclick = () => {
				window.focus();
				n.close();
			};
		} catch {
			// Ignore notification errors
		}
	}
}

export const timerAlerts = new TimerAlertsStore();
