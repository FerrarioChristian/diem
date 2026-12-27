import { describe, expect, test } from 'bun:test';
import {
	computeDurationCalibration,
	computeDurationCalibrationFromSummary,
	roundCalibratedMinutes
} from '#lib/domain/calibration.js';

describe('unified duration calibration (B.7)', () => {
	test('roundCalibratedMinutes preserves exact minutes under 20m and snaps to 5m at 20m+', () => {
		expect(roundCalibratedMinutes(7.4)).toBe(7);
		expect(roundCalibratedMinutes(14.6)).toBe(15);
		expect(roundCalibratedMinutes(22)).toBe(20);
		expect(roundCalibratedMinutes(63)).toBe(65);
		expect(roundCalibratedMinutes(900, 360)).toBe(360);
	});

	test('computeDurationCalibration filters sub-minute clicks and >12h outliers', () => {
		const res = computeDurationCalibration({
			actualDurationsSeconds: [
				12, // accidental click (< 60s) -> ignored
				3600, // 60m
				3900, // 65m
				3600, // 60m
				20 * 3600 // forgotten 20h timer -> ignored
			],
			estimatedMinutes: 45,
			minSamples: 3,
			minDeltaMinutes: 5
		});

		expect(res).not.toBeNull();
		expect(res!.sampleCount).toBe(3);
		expect(res!.suggestedMinutes).toBe(60);
		expect(res!.deltaMinutes).toBe(15);
		expect(res!.shouldSuggest).toBe(true);
	});

	test('computeDurationCalibrationFromSummary suppresses suggestion when below minSamples or close to estimate', () => {
		const tooFew = computeDurationCalibrationFromSummary({
			sampleCount: 2,
			averageMinutes: 60,
			estimatedMinutes: 30,
			minSamples: 3
		});
		expect(tooFew?.shouldSuggest).toBe(false);

		const alreadyAccurate = computeDurationCalibrationFromSummary({
			sampleCount: 10,
			averageMinutes: 46,
			estimatedMinutes: 45,
			minSamples: 3,
			minDeltaMinutes: 5
		});
		expect(alreadyAccurate?.suggestedMinutes).toBe(45);
		expect(alreadyAccurate?.shouldSuggest).toBe(false);
	});
});
