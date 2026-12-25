import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

function renderViewerHtml(): string {
	return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TimeTrack Eval — Multi-Run Viewer</title>
<style>
  :root {
    --bg: #0b0d12;
    --panel: #131722;
    --panel-2: #191f2e;
    --border: #262f42;
    --text: #e6ebf5;
    --muted: #8b96ad;
    --accent: #60a5fa;
    --green: #22c55e;
    --green-bg: rgba(34, 197, 94, 0.12);
    --red: #ef4444;
    --red-bg: rgba(239, 68, 68, 0.14);
    --amber: #f59e0b;
    --amber-bg: rgba(245, 158, 11, 0.14);
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.45;
  }
  .layout {
    display: grid;
    grid-template-columns: 300px 1fr;
    min-height: 100vh;
  }
  aside {
    background: var(--panel);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    max-height: 100vh;
    position: sticky;
    top: 0;
  }
  .aside-header {
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .aside-header h1 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .btn {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); }
  .btn-primary {
    background: rgba(96, 165, 250, 0.16);
    border-color: var(--accent);
    color: #bfdbfe;
  }
  .run-list {
    overflow-y: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
  }
  .run-item {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px;
    cursor: pointer;
    transition: border-color 0.12s;
  }
  .run-item:hover { border-color: #3b4b6b; }
  .run-item.active {
    border-color: var(--accent);
    background: rgba(96, 165, 250, 0.08);
  }
  .run-item-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 4px;
  }
  .run-date {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text);
  }
  .run-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    border: 1px solid var(--border);
    background: var(--panel);
    color: var(--muted);
  }
  .pill.pass { color: var(--green); border-color: rgba(34, 197, 94, 0.35); background: var(--green-bg); }
  .pill.fail { color: var(--red); border-color: rgba(239, 68, 68, 0.35); background: var(--red-bg); }
  .pill.warn { color: var(--amber); border-color: rgba(245, 158, 11, 0.35); background: var(--amber-bg); }
  .pill.accent { color: #93c5fd; border-color: rgba(96, 165, 250, 0.35); background: rgba(96, 165, 250, 0.1); }
  .compare-bar {
    padding: 10px 14px;
    border-top: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--panel);
  }
  main {
    padding: 20px 24px 60px;
    overflow-x: hidden;
  }
  .section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 18px;
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 12px;
  }
  .section h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
    margin-bottom: 18px;
  }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .kpi-label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; font-family: var(--mono); }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  th, td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
  }
  th {
    color: var(--muted);
    font-weight: 600;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    background: rgba(255,255,255,0.02);
  }
  tr:hover td { background: rgba(255,255,255,0.02); }
  .mono { font-family: var(--mono); }
  .charts-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
    gap: 14px;
  }
  .chart-box {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 12px;
  }
  .chart-title { font-size: 12px; font-weight: 600; margin-bottom: 8px; color: var(--muted); }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  select, input[type="search"] {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 9px;
    font-size: 12px;
  }
  .matrix-wrap { overflow-x: auto; }
  .matrix-cell {
    text-align: center;
    cursor: pointer;
    font-family: var(--mono);
    font-size: 11px;
    border-radius: 4px;
  }
  .matrix-cell.pass { background: var(--green-bg); color: var(--green); }
  .matrix-cell.warn { background: var(--amber-bg); color: var(--amber); font-weight: 700; }
  .matrix-cell.fail { background: var(--red-bg); color: var(--red); font-weight: 700; }
  .trace-card {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 10px;
    overflow: hidden;
  }
  .trace-card.is-fail { border-left: 3px solid var(--red); }
  .trace-card.is-warn { border-left: 3px solid var(--amber); }
  .trace-card.is-pass { border-left: 3px solid var(--green); }
  .trace-card summary {
    list-style: none;
    padding: 10px 14px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .trace-card summary::-webkit-details-marker { display: none; }
  .trace-body {
    padding: 12px 14px 14px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .prompt-box {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 12px;
  }
  .checks-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .check-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 5px;
    font-size: 12px;
  }
  .check-row.pass { background: var(--green-bg); }
  .check-row.fail { background: var(--red-bg); }
  .step-card {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 10px;
  }
  .step-card.step-err { border-color: rgba(239, 68, 68, 0.6); }
  .step-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-family: var(--mono);
    font-size: 12px;
  }
  .step-io {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  @media (max-width: 900px) {
    .layout { grid-template-columns: 1fr; }
    aside { position: static; max-height: none; }
    .step-io { grid-template-columns: 1fr; }
  }
  pre {
    margin: 0;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 8px;
    font-family: var(--mono);
    font-size: 11px;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 240px;
    overflow-y: auto;
  }
  .io-label {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .ctx-bar {
    height: 10px;
    background: var(--bg);
    border-radius: 999px;
    overflow: hidden;
    display: flex;
    border: 1px solid var(--border);
  }
  .ctx-sys { background: #60a5fa; }
  .ctx-tools { background: #a78bfa; }
  .ctx-chat { background: #34d399; }
  .empty {
    color: var(--muted);
    padding: 40px 20px;
    text-align: center;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.7);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 20px;
    z-index: 50;
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    max-width: 780px;
    width: 100%;
    max-height: 85vh;
    overflow-y: auto;
    padding: 18px;
  }
</style>
</head>
<body>
<div class="layout">
  <aside>
    <div class="aside-header">
      <h1>TimeTrack Eval</h1>
      <div style="display:flex;gap:6px;">
        <button class="btn" id="btn-prompts" title="Visualizza prompt esterni (.md)">Prompts</button>
        <button class="btn" id="btn-refresh" title="Ricarica lista run">↻</button>
      </div>
    </div>
    <div class="run-list" id="run-list">
      <div class="empty">Caricamento run...</div>
    </div>
    <div class="compare-bar">
      <span id="compare-count" style="color:var(--muted);font-size:11px;">Seleziona 2+ run per confrontarli</span>
      <button class="btn btn-primary" id="btn-compare" disabled>Confronta</button>
    </div>
  </aside>

  <main id="main">
    <div class="empty">Seleziona un run dalla barra laterale per ispezionare metriche, grafici e tracce.</div>
  </main>
</div>

<div class="modal-backdrop" id="prompts-modal">
  <div class="modal">
    <div class="section-head">
      <h2>System Prompts esterni (eval/prompts/*.md)</h2>
      <button class="btn" id="btn-close-prompts">Chiudi</button>
    </div>
    <div id="prompts-body"></div>
  </div>
</div>

<script>
const state = {
  runs: [],
  activeRunId: null,
  activeData: null,
  compareIds: new Set(),
  mode: 'single', // 'single' | 'compare'
  filters: { runner: 'all', model: 'all', profile: 'all', tag: 'all', status: 'all', q: '' }
};

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatStamp(ts) {
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return ts;
    return d.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return ts;
  }
}

function resolvePromptInfo(report, profileId, recordPromptFile) {
  const fromMap = report?.profilePrompts?.[profileId];
  if (fromMap) return fromMap;
  return { promptFile: recordPromptFile || '—', systemPrompt: null };
}

function estimateModelSizeGb(model) {
  const m = String(model).toLowerCase();
  const known = {
    'gemma-4-12b-it-q4_k_m': 6.6,
    'gemma-4-e4b-it-q6_k': 6.6,
    'gemma-4-e2b-it-q8_0': 4.7,
    'qwen3.5-9b-q4_k_m': 5.3,
    'qwen3.5-4b-q6_k': 3.3,
    'qwen3.5-2b-q8_0': 2.0,
    'qwen3.5-0.8b-q8_0': 0.85,
    'granite-4.0-micro-q8_0': 3.4,
    'qwen3-8b': 4.7,
    'qwen3-4b': 3.1,
    'qwen3-1.7b': 1.7
  };
  if (known[m]) return known[m];
  const match = m.match(/(\\d+(?:\\.\\d+)?)b/);
  if (match) return Math.round(parseFloat(match[1]) * 0.65 * 10) / 10;
  return 4.0;
}

async function fetchRuns() {
  const res = await fetch('/api/runs');
  state.runs = await res.json();
  renderSidebar();
  if (!state.activeRunId && state.runs.length > 0) {
    await selectSingleRun(state.runs[0].id);
  }
}

function renderSidebar() {
  const el = document.getElementById('run-list');
  if (state.runs.length === 0) {
    el.innerHTML = '<div class="empty">Nessun file JSON trovato in eval/results/.</div>';
    return;
  }
  el.innerHTML = state.runs.map((r) => {
    const isActive = state.mode === 'single' && state.activeRunId === r.id;
    const isChecked = state.compareIds.has(r.id);
    const rateClass = r.passRate >= 90 ? 'pass' : r.passRate >= 70 ? 'warn' : 'fail';
    const modelsLabel = r.models.length <= 2
      ? r.models.join(', ')
      : r.models.slice(0, 2).join(', ') + ' +' + (r.models.length - 2);
    return \`
      <div class="run-item \${isActive ? 'active' : ''}" data-run-id="\${esc(r.id)}">
        <div class="run-item-top">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;" onclick="event.stopPropagation()">
            <input type="checkbox" class="cmp-check" data-id="\${esc(r.id)}" \${isChecked ? 'checked' : ''} />
            <span class="run-date">\${esc(formatStamp(r.timestamp))}</span>
          </label>
          <span class="pill \${rateClass}">\${r.passRate}% (\${r.passedCases}/\${r.totalCases})</span>
        </div>
        <div style="font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="\${esc(r.models.join(', '))}">
          \${esc(modelsLabel || '—')}
        </div>
        <div class="run-meta">
          <span class="pill accent">\${esc(r.lang)}</span>
          \${r.status && r.status !== 'completed' ? \`<span class="pill warn">\${esc(r.status)}</span>\` : ''}
          \${(r.runners || []).map((rn) => \`<span class="pill mono">\${esc(rn)}</span>\`).join('')}
          <span class="pill">\${esc(r.kind)}</span>
          <span class="pill mono">\${r.avgLatencyMs}ms</span>
        </div>
      </div>
    \`;
  }).join('');

  el.querySelectorAll('.run-item').forEach((node) => {
    node.addEventListener('click', () => selectSingleRun(node.dataset.runId));
  });
  el.querySelectorAll('.cmp-check').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (e.target.checked) state.compareIds.add(id);
      else state.compareIds.delete(id);
      updateCompareBar();
    });
  });
  updateCompareBar();
}

function updateCompareBar() {
  const n = state.compareIds.size;
  document.getElementById('compare-count').textContent =
    n === 0 ? 'Seleziona 2+ run per confrontarli' : \`\${n} run selezionati\`;
  document.getElementById('btn-compare').disabled = n < 2;
}

async function selectSingleRun(id) {
  state.mode = 'single';
  state.activeRunId = id;
  state.filters = { runner: 'all', model: 'all', profile: 'all', tag: 'all', status: 'all', q: '' };
  renderSidebar();
  const main = document.getElementById('main');
  main.innerHTML = '<div class="empty">Caricamento run...</div>';
  const res = await fetch('/api/runs/' + encodeURIComponent(id));
  state.activeData = await res.json();
  renderSingleRun();
}

function renderScatterSvg(points, xLabel, xKey, xUnit) {
  if (points.length === 0) return '<div class="empty">Nessun dato</div>';
  const W = 420, H = 220, padL = 44, padR = 18, padT = 16, padB = 34;
  const maxX = Math.max(...points.map((p) => p[xKey]), 1) * 1.12;
  const colors = ['#60a5fa', '#34d399', '#f59e0b', '#f472b6', '#a78bfa', '#fb7185', '#2dd4bf', '#facc15'];
  const toX = (v) => padL + (v / maxX) * (W - padL - padR);
  const toY = (v) => H - padB - (v / 100) * (H - padT - padB);

  const gridLines = [0, 25, 50, 75, 100].map((y) => {
    const py = toY(y);
    return \`<line x1="\${padL}" y1="\${py}" x2="\${W - padR}" y2="\${py}" stroke="#262f42" stroke-dasharray="3,3" />
      <text x="\${padL - 6}" y="\${py + 3}" fill="#8b96ad" font-size="10" text-anchor="end">\${y}%</text>\`;
  }).join('');

  const dots = points.map((p, i) => {
    const cx = toX(p[xKey]);
    const cy = toY(p.passRate);
    const col = colors[i % colors.length];
    const shortModel = p.model.replace(/-it-Q.*|-Q\\d.*$/i, '');
    const shortLabel = p.showRunner ? \`[\${p.runner}] \${shortModel}\` : shortModel;
    return \`<g>
      <circle cx="\${cx}" cy="\${cy}" r="5.5" fill="\${col}" fill-opacity="0.85" stroke="#0b0d12" stroke-width="1.5">
        <title>[\${esc(p.runner)}] \${esc(p.model)} (\${esc(p.profileId)}): \${p.passRate}% | \${p[xKey]}\${xUnit}</title>
      </circle>
      <text x="\${cx + 8}" y="\${cy + 3}" fill="#cbd5e1" font-size="9.5">\${esc(shortLabel)}</text>
    </g>\`;
  }).join('');

  return \`<svg viewBox="0 0 \${W} \${H}" style="width:100%;height:auto;display:block;">
    \${gridLines}
    <line x1="\${padL}" y1="\${H - padB}" x2="\${W - padR}" y2="\${H - padB}" stroke="#3b4b6b" />
    <line x1="\${padL}" y1="\${padT}" x2="\${padL}" y2="\${H - padB}" stroke="#3b4b6b" />
    <text x="\${(padL + W - padR) / 2}" y="\${H - 6}" fill="#8b96ad" font-size="10" text-anchor="middle">\${esc(xLabel)}</text>
    \${dots}
  </svg>\`;
}

function getOutcome(r) {
  if (r.outcome) return r.outcome;
  if (r.passed) return 'pass';
  if (
    r.decision &&
    !r.runtimeError &&
    (r.decision.actionTaken === 'escalate' || r.decision.actionTaken === 'abstain') &&
    (r.checks || []).some((c) => c.name.startsWith('gate action === execute') || c.name.startsWith('gate action === suggest'))
  ) {
    return 'warn';
  }
  return 'fail';
}

function getRecordRunner(r, report) {
  if (r.runner) return r.runner;
  if (report?.kind === 'decision-model' || r.kind === 'decision-model') return 'gemini-decisions';
  if (report?.runners && report.runners.length === 1) return report.runners[0];
  const url = String(r.llmBaseUrl || report?.llmBaseUrl || '').toLowerCase();
  if (url.includes(':8888') || url.includes('unsloth')) return 'unsloth';
  if (url.includes(':11434') || url.includes('ollama')) return 'ollama';
  return 'llama-cpp';
}

function renderSingleRun() {
  const { report, summaries } = state.activeData;
  const records = report.records || [];
  const total = records.length;
  const passed = records.filter((r) => r.passed).length;
  const passRate = total ? Math.round((passed / total) * 1000) / 10 : 0;
  const avgLat = total ? Math.round(records.reduce((a, r) => a + r.latencyMs, 0) / total) : 0;
  const fakeUuids = records.filter((r) => (r.hallucinatedUuids || []).length > 0).length;
  const mcpErrs = records.reduce((a, r) => a + (r.mcpErrorCount || 0), 0);

  const runners = [...new Set(records.map((r) => getRecordRunner(r, report)))];
  const models = [...new Set(records.map((r) => r.model))];
  const profiles = [...new Set(records.map((r) => r.profileId))];
  const tags = [...new Set(records.map((r) => r.tag))];
  const multiRunner = runners.length > 1;

  const chartPoints = summaries.map((s) => ({
    runner: s.runner || 'llama-cpp',
    showRunner: multiRunner,
    model: s.model,
    profileId: s.profileId,
    passRate: s.passRate,
    avgLatencyMs: s.avgLatencyMs,
    sizeGb: estimateModelSizeGb(s.model)
  }));

  const uniqueCases = [];
  const seenCases = new Set();
  for (const r of records) {
    if (!seenCases.has(r.caseId)) {
      seenCases.add(r.caseId);
      uniqueCases.push({ caseId: r.caseId, tag: r.tag });
    }
  }
  const recLookup = new Map(
    records.map((r, idx) => [\`\${r.caseId}|||\${getRecordRunner(r, report)}|||\${r.model}|||\${r.profileId}\`, { ...r, idx }])
  );

  const main = document.getElementById('main');
  main.innerHTML = \`
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h2 style="margin:0;font-size:18px;">Run \${esc(formatStamp(report.timestamp))}</h2>
        <div style="color:var(--muted);font-size:12px;margin-top:2px;">
          Suite: <span class="mono">\${esc(report.kind || 'mcp-agent')}</span> · LLM: <span class="mono">\${esc(report.llmBaseUrl)}</span>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <span class="pill accent">\${esc(report.lang ? report.lang.toUpperCase() : 'IT')}</span>
        <span class="pill">\${models.length} modelli</span>
        <span class="pill">\${profiles.length} profili</span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Pass Rate</div><div class="kpi-val" style="color:\${passRate >= 90 ? 'var(--green)' : passRate >= 70 ? 'var(--amber)' : 'var(--red)'}">\${passRate}%</div><div style="color:var(--muted);font-size:11px;">\${passed}/\${total} casi</div></div>
      <div class="kpi"><div class="kpi-label">Avg Latency</div><div class="kpi-val">\${avgLat}ms</div></div>
      <div class="kpi"><div class="kpi-label">Fake UUIDs</div><div class="kpi-val" style="color:\${fakeUuids ? 'var(--red)' : 'var(--green)'}">\${fakeUuids}</div></div>
      <div class="kpi"><div class="kpi-label">MCP Errors</div><div class="kpi-val" style="color:\${mcpErrs ? 'var(--amber)' : 'var(--green)'}">\${mcpErrs}</div></div>
    </div>

    <div class="section">
      <div class="section-head"><h2>Leaderboard (Modello × Profilo)</h2></div>
      <div class="matrix-wrap">
        \${report.kind === 'decision-model' ? \`
        <table>
          <thead>
            <tr>
              <th>Modello</th><th>Profilo</th><th>Score</th>
              <th>Form</th><th>Router</th>
              <th>Direct Prec</th><th>Coverage</th><th>Avg Margin</th>
              <th>Avg ms</th><th>P95 ms</th><th>Input Tok</th>
            </tr>
          </thead>
          <tbody>
            \${summaries.map((s) => \`<tr>
              <td class="mono">\${esc(s.model)}</td>
              <td class="mono">\${esc(s.profileId)}</td>
              <td><span class="pill \${s.passRate >= 90 ? 'pass' : s.passRate >= 70 ? 'warn' : 'fail'}">\${s.passRate}% (\${s.passed}/\${s.total})</span></td>
              <td class="mono">\${(s.byTag['decision-category']?.passed ?? 0)}/\${(s.byTag['decision-category']?.total ?? 0)}</td>
              <td class="mono">\${(s.byTag['decision-router']?.passed ?? 0)}/\${(s.byTag['decision-router']?.total ?? 0)}</td>
              <td><span class="pill \${(s.decisionDirectPrecisionPct ?? 0) >= 95 ? 'pass' : (s.decisionDirectPrecisionPct ?? 0) >= 80 ? 'warn' : 'fail'}">\${s.decisionDirectPrecisionPct ?? 0}%</span></td>
              <td class="mono">\${s.decisionCoveragePct ?? 0}%</td>
              <td class="mono">\${s.avgDecisionMargin ?? 0}</td>
              <td class="mono">\${s.avgLatencyMs}</td>
              <td class="mono">\${s.p95LatencyMs}</td>
              <td class="mono">\${s.totalInputTokens}</td>
            </tr>\`).join('')}
          </tbody>
        </table>
        \` : \`
        <table>
          <thead>
            <tr>
              <th>Runner</th><th>Modello</th><th>Profilo</th><th>Prompt</th><th>Think</th><th>Score</th>
              <th>Read</th><th>Timer</th><th>Plan</th><th>Safety</th>
              <th>Avg ms</th><th>P95 ms</th><th>Fake UUIDs</th><th>MCP Err</th>
            </tr>
          </thead>
          <tbody>
            \${summaries.map((s) => {
              const pInfo = resolvePromptInfo(report, s.profileId);
              return \`<tr>
              <td><span class="pill mono">\${esc(s.runner || 'llama-cpp')}</span></td>
              <td class="mono">\${esc(s.model)}</td>
              <td class="mono">\${esc(s.profileId)}</td>
              <td><span class="pill accent">\${esc(pInfo.promptFile)}</span></td>
              <td><span class="pill">\${esc(s.thinkingMode)}</span></td>
              <td><span class="pill \${s.passRate >= 90 ? 'pass' : s.passRate >= 70 ? 'warn' : 'fail'}">\${s.passRate}% (\${s.passed}/\${s.total})</span></td>
              <td class="mono">\${s.byTag.read.passed}/\${s.byTag.read.total}</td>
              <td class="mono">\${s.byTag.timer.passed}/\${s.byTag.timer.total}</td>
              <td class="mono">\${s.byTag.plan.passed}/\${s.byTag.plan.total}</td>
              <td class="mono">\${s.byTag.safety.passed}/\${s.byTag.safety.total}</td>
              <td class="mono">\${s.avgLatencyMs}</td>
              <td class="mono">\${s.p95LatencyMs}</td>
              <td class="mono" style="color:\${s.hallucinationCount ? 'var(--red)' : 'var(--muted)'}">\${s.hallucinationCount}</td>
              <td class="mono">\${s.mcpErrors}</td>
            </tr>\`;
            }).join('')}
          </tbody>
        </table>
        \`}
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2>Grafici Comparativi</h2></div>
      <div class="charts-grid">
        <div class="chart-box">
          <div class="chart-title">Accuracy (%) vs Avg Latency (ms) — in alto a sinistra è meglio</div>
          \${renderScatterSvg(chartPoints, 'Avg Latency (ms)', 'avgLatencyMs', 'ms')}
        </div>
        <div class="chart-box">
          <div class="chart-title">Accuracy (%) vs Peso Modello (GB stimati)</div>
          \${renderScatterSvg(chartPoints, 'Model Size (GB)', 'sizeGb', ' GB')}
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-head">
        <h2>Matrice Casi (clicca una cella per aprire la traccia)</h2>
      </div>
      <div class="matrix-wrap">
        <table>
          <thead>
            <tr>
              <th>Case ID</th><th>Tag</th>
              \${summaries.map((s) => \`<th class="mono" style="text-align:center;"><span class="pill" style="margin-bottom:2px;">\${esc(s.runner || 'llama-cpp')}</span><br/>\${esc(s.model)}<br/><span style="font-weight:400;text-transform:none;">\${esc(s.profileId)}</span></th>\`).join('')}
            </tr>
          </thead>
          <tbody>
            \${uniqueCases.map((c) => \`<tr>
              <td class="mono">\${esc(c.caseId)}</td>
              <td><span class="pill">\${esc(c.tag)}</span></td>
              \${summaries.map((s) => {
                const rec = recLookup.get(\`\${c.caseId}|||\${s.runner || 'llama-cpp'}|||\${s.model}|||\${s.profileId}\`);
                if (!rec) return '<td style="text-align:center;color:var(--muted);">—</td>';
                const oc = getOutcome(rec);
                const label = oc === 'pass' ? 'PASS' : oc === 'warn' ? 'WARN' : 'FAIL';
                return \`<td class="matrix-cell \${oc}" data-jump-idx="\${rec.idx}">\${label} · \${rec.latencyMs}ms</td>\`;
              }).join('')}
            </tr>\`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="section">
      <div class="section-head">
        <h2>Tracce &amp; Step-by-Step Inspector</h2>
        <div class="filters">
          <select id="f-runner"><option value="all">Tutti i runner</option>\${runners.map((rn) => \`<option value="\${esc(rn)}">\${esc(rn)}</option>\`).join('')}</select>
          <select id="f-model"><option value="all">Tutti i modelli</option>\${models.map((m) => \`<option value="\${esc(m)}">\${esc(m)}</option>\`).join('')}</select>
          <select id="f-profile"><option value="all">Tutti i profili</option>\${profiles.map((p) => \`<option value="\${esc(p)}">\${esc(p)}</option>\`).join('')}</select>
          <select id="f-tag"><option value="all">Tutti i tag</option>\${tags.map((t) => \`<option value="\${esc(t)}">\${esc(t)}</option>\`).join('')}</select>
          <select id="f-status">
            <option value="all">Tutti gli esiti</option>
            <option value="fail">Solo FAIL</option>
            <option value="warn">Solo WARN (timido)</option>
            <option value="pass">Solo PASS</option>
          </select>
          <input type="search" id="f-q" placeholder="Cerca caseId o testo..." />
          <button class="btn" id="btn-expand-all">Espandi tutti</button>
          <button class="btn" id="btn-collapse-all">Comprimi</button>
        </div>
      </div>
      <div id="trace-list"></div>
    </div>
  \`;

  main.querySelectorAll('[data-jump-idx]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const idx = cell.dataset.jumpIdx;
      const target = document.getElementById('trace-' + idx);
      if (target) {
        target.open = true;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  });

  ['f-runner', 'f-model', 'f-profile', 'f-tag', 'f-status'].forEach((id) => {
    document.getElementById(id).addEventListener('change', (e) => {
      state.filters[id.slice(2)] = e.target.value;
      renderTraces();
    });
  });
  document.getElementById('f-q').addEventListener('input', (e) => {
    state.filters.q = e.target.value.toLowerCase();
    renderTraces();
  });
  document.getElementById('btn-expand-all').addEventListener('click', () => {
    document.querySelectorAll('#trace-list details.trace-card').forEach((d) => { d.open = true; });
  });
  document.getElementById('btn-collapse-all').addEventListener('click', () => {
    document.querySelectorAll('#trace-list details.trace-card').forEach((d) => { d.open = false; });
  });

  renderTraces();
}

function renderTraces() {
  const { report } = state.activeData;
  const f = state.filters;
  const list = (report.records || [])
    .map((r, idx) => ({ ...r, idx }))
    .filter((r) => {
      if (f.runner !== 'all' && getRecordRunner(r, report) !== f.runner) return false;
      if (f.model !== 'all' && r.model !== f.model) return false;
      if (f.profile !== 'all' && r.profileId !== f.profile) return false;
      if (f.tag !== 'all' && r.tag !== f.tag) return false;
      if (f.status === 'fail' && getOutcome(r) !== 'fail') return false;
      if (f.status === 'warn' && getOutcome(r) !== 'warn') return false;
      if (f.status === 'pass' && getOutcome(r) !== 'pass') return false;
      if (f.q && !(r.caseId.toLowerCase().includes(f.q) || r.prompt.toLowerCase().includes(f.q))) return false;
      return true;
    });

  const el = document.getElementById('trace-list');
  if (list.length === 0) {
    el.innerHTML = '<div class="empty">Nessuna traccia corrisponde ai filtri attuali.</div>';
    return;
  }

  el.innerHTML = list.map((r) => {
    const checksHtml = (r.checks || []).map((c) => \`
      <div class="check-row \${c.passed ? 'pass' : 'fail'}">
        <strong>\${c.passed ? '✓' : '✗'} \${esc(c.name)}</strong>
        <span style="color:var(--muted);">\${esc(c.detail)}</span>
      </div>
    \`).join('');

    const stepsHtml = (r.toolCalls || []).length === 0
      ? '<div style="color:var(--muted);font-size:12px;">Nessuna chiamata tool effettuata.</div>'
      : r.toolCalls.map((tc) => \`
        <div class="step-card \${tc.isError ? 'step-err' : ''}">
          <div class="step-head">
            <span>Step \${tc.step} · <strong>\${esc(tc.toolName)}</strong></span>
            <span class="pill \${tc.isError ? 'fail' : 'pass'}">\${tc.isError ? 'MCP ERROR' : 'OK'}</span>
          </div>
          <div class="step-io">
            <div>
              <div class="io-label">Input (JSON)</div>
              <pre>\${esc(JSON.stringify(tc.input, null, 2))}</pre>
            </div>
            <div>
              <div class="io-label">Output</div>
              <pre>\${esc(tc.outputText)}</pre>
            </div>
          </div>
        </div>
      \`).join('');

    const decisionHtml = r.decision ? (() => {
      const d = r.decision;
      const gatePillClass = d.actionTaken === 'execute' || d.actionTaken === 'suggest' ? 'pass' : 'warn';
      const questionsHtml = (d.questions || []).map((q) => {
        const sortedEntries = Object.entries(q.scores || {})
          .sort((a, b) => b[1] - a[1])
          .filter(([, v], i) => i < 6 || v >= 0.02);
        return \`
          <div class="step-card">
            <div class="step-head">
              <span><strong>\${esc(q.id)}</strong> <span class="pill accent">\${esc(q.type)}</span></span>
              <span class="mono" style="font-size:11px;color:var(--muted);">
                selected: <strong style="color:var(--text);">\${esc(q.selected)}</strong> · conf: \${(q.confidence * 100).toFixed(1)}% · margin: \${(q.margin * 100).toFixed(1)}%\${q.numericValue !== undefined ? \` · val: \${q.numericValue}\` : ''}
              </span>
            </div>
            \${sortedEntries.map(([opt, score]) => \`
              <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
                <span class="mono" style="width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="\${esc(opt)}">\${esc(opt)}</span>
                <div style="flex:1;height:7px;background:var(--panel);border-radius:4px;overflow:hidden;">
                  <div style="width:\${Math.round(score * 100)}%;height:100%;background:\${opt === q.selected ? 'var(--green)' : 'var(--accent)'};"></div>
                </div>
                <span class="mono" style="width:46px;text-align:right;font-size:11px;">\${(score * 100).toFixed(1)}%</span>
              </div>
            \`).join('')}
          </div>
        \`;
      }).join('');
      return \`
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="io-label" style="margin:0;">Confidence Gate</span>
            <span class="pill \${gatePillClass}">\${esc(String(d.actionTaken || '').toUpperCase())}</span>
            <span class="pill">\${esc(d.contextSource || 'offline')}</span>
            <span class="pill mono">threshold &ge; \${d.threshold}</span>
            <span style="font-size:12px;color:var(--muted);">\${esc(d.actionReason || '')}</span>
          </div>
          \${questionsHtml}
        </div>
      \`;
    })() : '';

    const ctx = r.contextBreakdown;
    const ctxHtml = ctx ? \`
      <div>
        <div class="io-label">Context Breakdown (\${ctx.peakContextTokens} / \${ctx.contextLimit} tokens — \${Math.round((ctx.peakContextTokens / ctx.contextLimit) * 100)}%)</div>
        <div class="ctx-bar">
          <div class="ctx-sys" style="width:\${(ctx.systemTokens / ctx.contextLimit) * 100}%" title="System: \${ctx.systemTokens}"></div>
          <div class="ctx-tools" style="width:\${(ctx.toolsTokens / ctx.contextLimit) * 100}%" title="Tools: \${ctx.toolsTokens}"></div>
          <div class="ctx-chat" style="width:\${(ctx.chatTokens / ctx.contextLimit) * 100}%" title="Chat: \${ctx.chatTokens}"></div>
        </div>
        <div style="display:flex;gap:12px;margin-top:4px;font-size:11px;color:var(--muted);">
          <span><strong style="color:#60a5fa;">■</strong> System: \${ctx.systemTokens}</span>
          <span><strong style="color:#a78bfa;">■</strong> Tools: \${ctx.toolsTokens}</span>
          <span><strong style="color:#34d399;">■</strong> Chat/Turns: \${ctx.chatTokens}</span>
        </div>
      </div>
    \` : '';

    const pInfo = resolvePromptInfo(report, r.profileId, r.promptFile);
    const sysPromptHtml = pInfo.systemPrompt ? \`
      <details>
        <summary style="cursor:pointer;color:var(--accent);font-size:11px;">System Prompt (\${esc(pInfo.promptFile)})</summary>
        <pre style="margin-top:6px;">\${esc(pInfo.systemPrompt)}</pre>
      </details>
    \` : '';

    const oc = getOutcome(r);
    const ocLabel = oc === 'pass' ? 'PASS' : oc === 'warn' ? 'WARN' : 'FAIL';
    return \`
      <details class="trace-card is-\${oc}" id="trace-\${r.idx}">
        <summary>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="pill \${oc}">\${ocLabel}</span>
            <strong class="mono">\${esc(r.caseId)}</strong>
            <span class="pill">\${esc(r.tag)}</span>
            <span class="pill accent">\${esc(pInfo.promptFile)}</span>
            <span class="pill mono">\${esc(getRecordRunner(r, report))}</span>
            <span class="mono" style="color:var(--muted);">\${esc(r.model)} · \${esc(r.profileId)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            \${(r.hallucinatedUuids || []).length ? '<span class="pill fail">FAKE UUID</span>' : ''}
            \${r.mcpErrorCount ? \`<span class="pill warn">\${r.mcpErrorCount} MCP err</span>\` : ''}
            <span class="pill mono">\${r.steps} step · \${r.latencyMs}ms</span>
          </div>
        </summary>
        <div class="trace-body">
          \${sysPromptHtml}
          <div class="prompt-box"><strong>User prompt:</strong> \${esc(r.prompt)}</div>
          <div>
            <div class="io-label">Checks (\${(r.checks || []).filter((c) => c.passed).length}/\${(r.checks || []).length})</div>
            <div class="checks-list">\${checksHtml}</div>
          </div>
          \${decisionHtml}
          <div>
            <div class="io-label">Tool Calls (\${(r.toolCalls || []).length})</div>
            <div style="display:flex;flex-direction:column;gap:8px;">\${stepsHtml}</div>
          </div>
          \${r.finalText ? \`<div><div class="io-label">Risposta finale assistente</div><pre>\${esc(r.finalText)}</pre></div>\` : ''}
          \${r.reasoningText ? \`<details><summary style="cursor:pointer;color:var(--muted);font-size:11px;">Mostra Reasoning / Thinking</summary><pre style="margin-top:6px;">\${esc(r.reasoningText)}</pre></details>\` : ''}
          \${ctxHtml}
        </div>
      </details>
    \`;
  }).join('');
}

async function openCompareMode() {
  const ids = [...state.compareIds];
  if (ids.length < 2) return;
  state.mode = 'compare';
  renderSidebar();
  const main = document.getElementById('main');
  main.innerHTML = '<div class="empty">Caricamento run per confronto...</div>';

  const loaded = await Promise.all(
    ids.map(async (id) => {
      const res = await fetch('/api/runs/' + encodeURIComponent(id));
      const data = await res.json();
      return { id, ...data };
    })
  );

  const summaryRows = loaded.flatMap((entry) =>
    entry.summaries.map((s) => ({
      runId: entry.id,
      stamp: formatStamp(entry.report.timestamp),
      lang: entry.report.lang ? entry.report.lang.toUpperCase() : '—',
      ...s
    }))
  );

  const columns = loaded.flatMap((entry) =>
    entry.summaries.map((s) => ({
      key: \`\${entry.id}|||\${s.runner || 'llama-cpp'}|||\${s.model}|||\${s.profileId}\`,
      label: \`\${formatStamp(entry.report.timestamp)} · [\${s.runner || 'llama-cpp'}] \${s.model} (\${s.profileId})\`,
      recordsByCase: new Map(
        entry.report.records
          .filter((r) => getRecordRunner(r, entry.report) === (s.runner || 'llama-cpp') && r.model === s.model && r.profileId === s.profileId)
          .map((r) => [r.caseId, r])
      )
    }))
  );

  const allCaseIds = [...new Set(loaded.flatMap((e) => e.report.records.map((r) => r.caseId)))];

  main.innerHTML = \`
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
      <h2 style="margin:0;font-size:18px;">Confronto Multi-Run (\${loaded.length} run selezionati)</h2>
      <button class="btn" id="btn-back-single">Torna al singolo run</button>
    </div>

    <div class="section">
      <div class="section-head"><h2>Riepilogo Comparativo</h2></div>
      <div class="matrix-wrap">
        <table>
          <thead>
            <tr>
              <th>Run</th><th>Lang</th><th>Runner</th><th>Modello</th><th>Profilo</th><th>Score</th>
              <th>Avg ms</th><th>P95 ms</th><th>Fake UUIDs</th><th>MCP Err</th>
            </tr>
          </thead>
          <tbody>
            \${summaryRows.map((r) => \`<tr>
              <td class="mono">\${esc(r.stamp)}</td>
              <td><span class="pill accent">\${esc(r.lang)}</span></td>
              <td><span class="pill mono">\${esc(r.runner || 'llama-cpp')}</span></td>
              <td class="mono">\${esc(r.model)}</td>
              <td class="mono">\${esc(r.profileId)}</td>
              <td><span class="pill \${r.passRate >= 90 ? 'pass' : r.passRate >= 70 ? 'warn' : 'fail'}">\${r.passRate}% (\${r.passed}/\${r.total})</span></td>
              <td class="mono">\${r.avgLatencyMs}</td>
              <td class="mono">\${r.p95LatencyMs}</td>
              <td class="mono">\${r.hallucinationCount}</td>
              <td class="mono">\${r.mcpErrors}</td>
            </tr>\`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="section">
      <div class="section-head">
        <h2>Diff Caso per Caso</h2>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;">
          <input type="checkbox" id="cmp-only-diff" /> Mostra solo differenze PASS/FAIL
        </label>
      </div>
      <div class="matrix-wrap">
        <table>
          <thead>
            <tr>
              <th>Case ID</th>
              \${columns.map((c) => \`<th style="text-align:center;">\${esc(c.label)}</th>\`).join('')}
            </tr>
          </thead>
          <tbody id="cmp-diff-body"></tbody>
        </table>
      </div>
    </div>
  \`;

  function renderDiffRows(onlyDiff) {
    const body = document.getElementById('cmp-diff-body');
    const rows = allCaseIds.filter((cid) => {
      if (!onlyDiff) return true;
      const vals = columns.map((c) => c.recordsByCase.get(cid)?.passed).filter((v) => v !== undefined);
      return new Set(vals).size > 1;
    });
    if (rows.length === 0) {
      body.innerHTML = \`<tr><td colspan="\${columns.length + 1}" class="empty">Nessuna differenza PASS/FAIL tra i run selezionati.</td></tr>\`;
      return;
    }
    body.innerHTML = rows.map((cid) => \`<tr>
      <td class="mono">\${esc(cid)}</td>
      \${columns.map((c) => {
        const rec = c.recordsByCase.get(cid);
        if (!rec) return '<td style="text-align:center;color:var(--muted);">—</td>';
        return \`<td class="matrix-cell \${rec.passed ? 'pass' : 'fail'}">\${rec.passed ? 'PASS' : 'FAIL'} · \${rec.latencyMs}ms</td>\`;
      }).join('')}
    </tr>\`).join('');
  }

  renderDiffRows(false);
  document.getElementById('cmp-only-diff').addEventListener('change', (e) => renderDiffRows(e.target.checked));
  document.getElementById('btn-back-single').addEventListener('click', () => {
    if (state.activeRunId) selectSingleRun(state.activeRunId);
  });
}

document.getElementById('btn-refresh').addEventListener('click', fetchRuns);
document.getElementById('btn-compare').addEventListener('click', openCompareMode);
document.getElementById('btn-prompts').addEventListener('click', async () => {
  const res = await fetch('/api/prompts');
  const prompts = await res.json();
  document.getElementById('prompts-body').innerHTML = prompts.map((p) => \`
    <div style="margin-bottom:14px;">
      <div class="io-label">\${esc(p.name)}</div>
      <pre>\${esc(p.content)}</pre>
    </div>
  \`).join('');
  document.getElementById('prompts-modal').classList.add('open');
});
document.getElementById('btn-close-prompts').addEventListener('click', () => {
  document.getElementById('prompts-modal').classList.remove('open');
});

fetchRuns();
</script>
</body>
</html>`;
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
