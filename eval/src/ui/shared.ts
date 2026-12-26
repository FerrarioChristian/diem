/**
 * Shared HTML/JS utilities for both the standalone eval HTML report (`report-html.ts`)
 * and the interactive multi-run eval viewer (`viewer-html.ts`).
 */

export function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

export function safeJsonForScript(data: unknown): string {
	return JSON.stringify(data).replaceAll('</', '<\\/');
}

/**
 * Generates shared client-side JS helpers embedded in both eval HTML dashboards
 * so escaping, model catalog lookups, runner inference, and outcome classification
 * stay identical between standalone reports and the live viewer.
 */
export function buildClientSharedHelpersJs(catalogExpr: string): string {
	return `
function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const FAMILY_COLORS = {
  'Qwen 3.5': '#5b8cff',
  'Gemma 4': '#1f9d63',
  'Qwen 3': '#a855f7',
  'Qwen 2.5': '#d4901f',
  'Granite': '#06b6d4',
  'LFM': '#ec4899',
  'Altro': '#8f9bb3'
};

function inferModelParamsB(model) {
  const s = String(model || '').toLowerCase();
  const entry = (${catalogExpr})?.[s];
  if (entry && entry.paramsB > 0) return entry.paramsB;
  const m = s.match(/(?:^|[-_/])e?(\\d+(?:\\.\\d+)?)b(?:[-_.:]|$)/i);
  if (m) return Number(m[1]);
  return null;
}

function getModelFamily(model) {
  const s = String(model || '').toLowerCase();
  const entry = (${catalogExpr})?.[s];
  if (entry && entry.family) return entry.family;
  if (s.includes('qwen4') || s.includes('qwen-4')) return 'Qwen 4';
  if (s.includes('qwen3.5')) return 'Qwen 3.5';
  if (s.includes('qwen3')) return 'Qwen 3';
  if (s.includes('qwen2.5')) return 'Qwen 2.5';
  if (s.includes('gemma4') || s.includes('gemma-4')) return 'Gemma 4';
  if (s.includes('granite')) return 'Granite';
  if (s.includes('ministral') || s.includes('mistral')) return 'Mistral';
  if (s.includes('llama')) return 'Llama';
  if (s.includes('lfm')) return 'LFM';
  return 'Altro';
}

function estimateModelSizeGb(model) {
  const m = String(model || '').toLowerCase();
  const entry = (${catalogExpr})?.[m];
  if (entry && entry.sizeGb > 0) return entry.sizeGb;
  const match = m.match(/(\\d+(?:\\.\\d+)?)b/);
  if (match) return Math.round(parseFloat(match[1]) * 0.65 * 10) / 10;
  return 4.0;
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
`;
}
