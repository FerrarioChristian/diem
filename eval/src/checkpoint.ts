import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { CaseRunRecord, EvalSuiteReport, RuntimeErrorKind } from './types.js';

export function makeRecordKey(params: {
	runner?: string;
	model: string;
	profileId: string;
	caseId: string;
	iteration?: number;
}): string {
	const base = `${params.runner ?? 'default'}|||${params.model}|||${params.profileId}|||${params.caseId}`;
	return params.iteration && params.iteration > 1 ? `${base}|||#${params.iteration}` : base;
}

/**
 * Classifies an unexpected exception from an LLM or tool call into either a timeout
 * or a generic runtime error so reports and retries can treat them distinctly.
 */
export function classifyRuntimeError(err: unknown): {
	message: string;
	errorKind: RuntimeErrorKind;
} {
	const name = err instanceof Error ? err.name : '';
	const message = err instanceof Error ? err.message : String(err);
	const isTimeout =
		name === 'TimeoutError' ||
		name === 'AbortError' ||
		/timed?\s*out|aborted due to timeout|signal timed out/i.test(message);
	return {
		message,
		errorKind: isTimeout ? 'timeout' : 'runtime'
	};
}

/**
 * Builds the default timestamped JSON path under `eval/results/`.
 */
export function buildReportJsonPath(evalDir: string, timestamp: string): string {
	const resultsDir = path.join(evalDir, 'results');
	mkdirSync(resultsDir, { recursive: true });
	const safeStamp = timestamp.replaceAll(':', '-').replace(/\.\d+Z$/, 'Z');
	return path.join(resultsDir, `${safeStamp}.json`);
}

/**
 * Atomically persists the report JSON (write `.tmp` then rename) so a sudden crash,
 * OOM, or Ctrl+C never corrupts or loses already-completed case results.
 */
export function writeReportAtomic(filePath: string, report: EvalSuiteReport): void {
	mkdirSync(path.dirname(filePath), { recursive: true });
	const tmpPath = `${filePath}.tmp`;
	writeFileSync(tmpPath, JSON.stringify(report, null, 2), 'utf8');
	renameSync(tmpPath, filePath);
}

/**
 * Loads an existing report JSON for `--resume`.
 * When `retryErrors` is true, records that ended with a `runtimeError` are dropped
 * from the completed set so they will be re-executed and replaced.
 */
export function loadResumeReport(
	filePath: string,
	options?: { retryErrors?: boolean }
): {
	report: EvalSuiteReport;
	completedKeys: Set<string>;
} {
	const resolved = path.resolve(filePath);
	if (!existsSync(resolved)) {
		throw new Error(`Resume file not found: ${resolved}`);
	}

	const raw = JSON.parse(readFileSync(resolved, 'utf8')) as EvalSuiteReport;
	if (!raw || !Array.isArray(raw.records)) {
		throw new Error(`Invalid eval report JSON at ${resolved} (missing records array).`);
	}

	const retryErrors = Boolean(options?.retryErrors);
	const keptRecords: CaseRunRecord[] = [];
	const completedKeys = new Set<string>();

	for (const rec of raw.records) {
		if (retryErrors && rec.runtimeError) {
			continue;
		}
		keptRecords.push(rec);
		completedKeys.add(
			makeRecordKey({
				runner: rec.runner,
				model: rec.model,
				profileId: rec.profileId,
				caseId: rec.caseId,
				iteration: rec.iteration
			})
		);
	}

	return {
		report: {
			...raw,
			records: keptRecords
		},
		completedKeys
	};
}

/**
 * Upserts a completed case record by `(runner, model, profileId, caseId)` key
 * so resumed runs never create duplicate entries for the same case.
 */
export function upsertRecord(records: CaseRunRecord[], next: CaseRunRecord): void {
	const key = makeRecordKey(next);
	const idx = records.findIndex((r) => makeRecordKey(r) === key);
	if (idx >= 0) {
		records[idx] = next;
	} else {
		records.push(next);
	}
}
