export interface DurationCalibration {
	sampleCount: number;
	averageMinutes: number;
	suggestedMinutes: number;
	estimatedMinutes: number | null;
	deltaMinutes: number | null;
	shouldSuggest: boolean;
}

const MIN_VALID_DURATION_SECONDS = 60;
const MAX_VALID_DURATION_SECONDS = 12 * 60 * 60;

/**
 * Rounds calibrated durations cleanly: exact whole minutes under 20m (keeps short routines crisp),
 * nearest 5-minute increment at 20m+ (keeps focus/work blocks clean for time-blocking).
 */
export function roundCalibratedMinutes(rawMinutes: number, maxMinutes = 720): number {
	const safe = Math.max(1, Math.min(maxMinutes, rawMinutes));
	if (safe < 20) return Math.max(1, Math.round(safe));
	return Math.max(20, Math.min(maxMinutes, Math.round(safe / 5) * 5));
}

export function computeDurationCalibrationFromSummary(params: {
	sampleCount: number;
	averageMinutes: number | null;
	estimatedMinutes: number | null;
	minSamples?: number;
	minDeltaMinutes?: number;
	maxMinutes?: number;
}): DurationCalibration | null {
	const {
		sampleCount,
		averageMinutes,
		estimatedMinutes,
		minSamples = 3,
		minDeltaMinutes = 3,
		maxMinutes = 720
	} = params;

	if (
		sampleCount <= 0 ||
		averageMinutes === null ||
		!Number.isFinite(averageMinutes) ||
		averageMinutes <= 0
	) {
		return null;
	}

	const roundedAvg = Math.round(averageMinutes * 10) / 10;
	const suggestedMinutes = roundCalibratedMinutes(averageMinutes, maxMinutes);
	const deltaMinutes = estimatedMinutes !== null ? suggestedMinutes - estimatedMinutes : null;
	const shouldSuggest =
		sampleCount >= minSamples &&
		(estimatedMinutes === null || Math.abs(suggestedMinutes - estimatedMinutes) >= minDeltaMinutes);

	return {
		sampleCount,
		averageMinutes: roundedAvg,
		suggestedMinutes,
		estimatedMinutes,
		deltaMinutes,
		shouldSuggest
	};
}

/**
 * Computes duration calibration from raw completed session durations (seconds),
 * ignoring sub-minute accidental clicks and >12h forgotten-timer outliers.
 */
export function computeDurationCalibration(params: {
	actualDurationsSeconds: number[];
	estimatedMinutes: number | null;
	minSamples?: number;
	minDeltaMinutes?: number;
	maxMinutes?: number;
}): DurationCalibration | null {
	const valid = params.actualDurationsSeconds.filter(
		(s) => Number.isFinite(s) && s >= MIN_VALID_DURATION_SECONDS && s <= MAX_VALID_DURATION_SECONDS
	);

	if (valid.length === 0) return null;
	const avgSeconds = valid.reduce((sum, s) => sum + s, 0) / valid.length;

	return computeDurationCalibrationFromSummary({
		sampleCount: valid.length,
		averageMinutes: avgSeconds / 60,
		estimatedMinutes: params.estimatedMinutes,
		minSamples: params.minSamples,
		minDeltaMinutes: params.minDeltaMinutes,
		maxMinutes: params.maxMinutes
	});
}
