export function snapMinutes(rawMinutes: number, step = 15): number {
	return Math.round(rawMinutes / step) * step;
}

export function minuteOffsetToHm(startMinute: number, offsetMinutes: number): string {
	const total = (((startMinute + offsetMinutes) % 1440) + 1440) % 1440;
	const hh = Math.floor(total / 60);
	const mm = total % 60;
	return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function computeDraggedTimeSlot(params: {
	startMinute: number;
	totalMinutes: number;
	pointerOffsetPx: number;
	hourHeightPx: number;
	durationMinutes: number;
	step?: number;
}): { offsetMinutes: number; timeHm: string; topPx: number; heightPx: number } {
	const step = params.step ?? 15;
	const rawMinutes = (params.pointerOffsetPx / params.hourHeightPx) * 60;
	const maxOffset = Math.max(0, params.totalMinutes - step);
	const snapped = Math.max(0, Math.min(maxOffset, snapMinutes(rawMinutes, step)));
	const safeDur = Math.max(step, params.durationMinutes);
	const clampedEnd = Math.min(params.totalMinutes, snapped + safeDur);
	return {
		offsetMinutes: snapped,
		timeHm: minuteOffsetToHm(params.startMinute, snapped),
		topPx: (snapped / 60) * params.hourHeightPx,
		heightPx: Math.max(22, ((clampedEnd - snapped) / 60) * params.hourHeightPx - 2)
	};
}

export function computeResizedDuration(params: {
	startOffsetMinutes: number;
	totalMinutes: number;
	pointerOffsetPx: number;
	hourHeightPx: number;
	minDuration?: number;
	maxDuration?: number;
	step?: number;
}): { durationMinutes: number; heightPx: number } {
	const step = params.step ?? 15;
	const minDuration = params.minDuration ?? step;
	const maxDuration = Math.min(
		params.maxDuration ?? 720,
		Math.max(minDuration, params.totalMinutes - params.startOffsetMinutes)
	);
	const pointerMinutes = (params.pointerOffsetPx / params.hourHeightPx) * 60;
	const rawDuration = pointerMinutes - params.startOffsetMinutes;
	const snapped = Math.max(minDuration, Math.min(maxDuration, snapMinutes(rawDuration, step)));
	return {
		durationMinutes: snapped,
		heightPx: Math.max(22, (snapped / 60) * params.hourHeightPx - 2)
	};
}
