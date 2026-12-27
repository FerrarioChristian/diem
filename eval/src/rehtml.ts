import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildHtmlReport, type EvalSuiteReport } from './report.js';

function resolveTargetJsonPath(arg?: string): string {
	if (arg) return path.resolve(process.cwd(), arg);
	const resultsDir = path.resolve(import.meta.dir, '..', 'results');
	const jsonFiles = readdirSync(resultsDir)
		.filter((f) => f.endsWith('.json'))
		.map((f) => {
			const full = path.join(resultsDir, f);
			return { full, mtimeMs: statSync(full).mtimeMs };
		})
		.sort((a, b) => b.mtimeMs - a.mtimeMs);
	if (jsonFiles.length === 0) {
		throw new Error(`No .json reports found in ${resultsDir}`);
	}
	return jsonFiles[0].full;
}

const jsonPath = resolveTargetJsonPath(process.argv[2]);
const report = JSON.parse(readFileSync(jsonPath, 'utf8')) as EvalSuiteReport;
const htmlPath = jsonPath.replace(/\.json$/i, '.html');
writeFileSync(htmlPath, buildHtmlReport(report), 'utf8');
console.log(`[eval:report] Regenerated ${htmlPath} from ${path.basename(jsonPath)}`);
