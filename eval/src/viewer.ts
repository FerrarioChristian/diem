import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderViewerHtml } from './ui/viewer-html.js';
import { inferRecordRunner, summarizeReport } from './report.js';
import type { EvalSuiteReport } from './types.js';

const EVAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS_DIR = path.join(EVAL_DIR, 'results');
const PROMPTS_DIR = path.join(EVAL_DIR, 'prompts');
const PORT = Number(process.env.EVAL_VIEWER_PORT || 4173);

interface RunIndexEntry {
	id: string;
	filename: string;
	timestamp: string;
	kind: string;
	status: string;
	lang: string;
	runners: string[];
	models: string[];
	profiles: string[];
	totalCases: number;
	passedCases: number;
	passRate: number;
	avgLatencyMs: number;
	fileSizeKb: number;
}

function listRunFiles(): string[] {
	if (!existsSync(RESULTS_DIR)) return [];
	return readdirSync(RESULTS_DIR)
		.filter((f) => f.endsWith('.json'))
		.sort((a, b) => b.localeCompare(a));
}

function detectLang(report: EvalSuiteReport): string {
	if (report.lang) return report.lang.toUpperCase();
	const samplePrompt = report.records[0]?.prompt ?? '';
	if (/what is|list all|which open|start the timer|schedule/i.test(samplePrompt)) return 'EN';
	return 'IT';
}

const runIndexCache = new Map<string, { mtimeMs: number; size: number; entry: RunIndexEntry }>();

function getRunIndex(): RunIndexEntry[] {
	const files = listRunFiles();
	const currentFiles = new Set(files);
	for (const cachedName of runIndexCache.keys()) {
		if (!currentFiles.has(cachedName)) {
			runIndexCache.delete(cachedName);
		}
	}

	const entries: RunIndexEntry[] = [];

	for (const filename of files) {
		const fullPath = path.join(RESULTS_DIR, filename);
		try {
			const stat = statSync(fullPath);
			const cached = runIndexCache.get(filename);
			if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
				entries.push(cached.entry);
				continue;
			}
			const raw = JSON.parse(readFileSync(fullPath, 'utf8')) as EvalSuiteReport;
			const records = Array.isArray(raw.records) ? raw.records : [];
			const totalCases = records.length;
			const passedCases = records.filter((r) => r.passed).length;
			const avgLatencyMs =
				totalCases > 0
					? Math.round(records.reduce((acc, r) => acc + (r.latencyMs ?? 0), 0) / totalCases)
					: 0;
			const runners =
				Array.isArray(raw.runners) && raw.runners.length > 0
					? raw.runners
					: [...new Set(records.map((r) => inferRecordRunner(r, raw)))];
			const entry: RunIndexEntry = {
				id: filename.replace(/\.json$/i, ''),
				filename,
				timestamp: raw.timestamp ?? filename.replace(/\.json$/i, ''),
				kind: raw.kind ?? 'mcp-agent',
				status: raw.status ?? 'completed',
				lang: detectLang(raw),
				runners,
				models: Array.isArray(raw.models) ? raw.models : [],
				profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
				totalCases,
				passedCases,
				passRate: totalCases > 0 ? Math.round((passedCases / totalCases) * 1000) / 10 : 0,
				avgLatencyMs,
				fileSizeKb: Math.round(stat.size / 1024)
			};
			runIndexCache.set(filename, { mtimeMs: stat.mtimeMs, size: stat.size, entry });
			entries.push(entry);
		} catch {
			// Skip unreadable JSON files
		}
	}

	return entries;
}

function loadRunById(
	id: string
): { report: EvalSuiteReport; summaries: ReturnType<typeof summarizeReport> } | null {
	const safeId = path.basename(id);
	const fullPath = path.join(RESULTS_DIR, `${safeId}.json`);
	if (!existsSync(fullPath)) return null;
	const report = JSON.parse(readFileSync(fullPath, 'utf8')) as EvalSuiteReport;
	return {
		report,
		summaries: summarizeReport(report)
	};
}

function listPrompts(): Array<{ name: string; content: string }> {
	if (!existsSync(PROMPTS_DIR)) return [];
	return readdirSync(PROMPTS_DIR)
		.filter((f) => f.endsWith('.md'))
		.sort()
		.map((name) => ({
			name,
			content: readFileSync(path.join(PROMPTS_DIR, name), 'utf8')
		}));
}

const server = Bun.serve({
	port: PORT,
	hostname: '127.0.0.1',
	fetch(req) {
		const url = new URL(req.url);

		if (url.pathname === '/api/runs') {
			return Response.json(getRunIndex());
		}

		if (url.pathname.startsWith('/api/runs/')) {
			const id = decodeURIComponent(url.pathname.slice('/api/runs/'.length));
			const data = loadRunById(id);
			if (!data) {
				return Response.json({ error: 'Run not found' }, { status: 404 });
			}
			return Response.json(data);
		}

		if (url.pathname === '/api/prompts') {
			return Response.json(listPrompts());
		}

		if (url.pathname === '/' || url.pathname === '/index.html') {
			return new Response(renderViewerHtml(), {
				headers: { 'Content-Type': 'text/html; charset=utf-8' }
			});
		}

		return new Response('Not Found', { status: 404 });
	}
});

console.log(`[eval:viewer] Multi-run dashboard ready at http://127.0.0.1:${server.port}`);
console.log(`[eval:viewer] Reading runs from ${RESULTS_DIR}`);
