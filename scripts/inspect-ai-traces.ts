import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AiTraceEvent, DecisionAnswerTrace } from '#lib/server/ai/telemetry/types.js';

interface CliOptions {
	file: string;
	last: number;
	kind?: 'router' | 'form' | 'chat';
	only?: 'escalations' | 'errors';
	full: boolean;
}

function parseArgs(argv: string[]): CliOptions {
	const opts: CliOptions = {
		file: resolve(process.env.AI_TRACE_FILE?.trim() || '.logs/ai-traces.jsonl'),
		last: 15,
		full: false
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--file' && argv[i + 1]) {
			opts.file = resolve(argv[++i]);
		} else if (arg === '--last' && argv[i + 1]) {
			const parsed = Number(argv[++i]);
			if (Number.isInteger(parsed) && parsed > 0) opts.last = parsed;
		} else if (arg === '--kind' && argv[i + 1]) {
			const val = argv[++i];
			if (val === 'router' || val === 'form' || val === 'chat') opts.kind = val;
		} else if (arg === '--only' && argv[i + 1]) {
			const val = argv[++i];
			if (val === 'escalations' || val === 'errors') opts.only = val;
		} else if (arg === '--full') {
			opts.full = true;
		}
	}
	return opts;
}

function renderBar(prob: number, width = 12): string {
	const clamped = Math.max(0, Math.min(1, prob));
	const filled = Math.round(clamped * width);
	return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${(clamped * 100).toFixed(1).padStart(5)}%`;
}

function printAnswers(answers: Record<string, DecisionAnswerTrace>): void {
	for (const ans of Object.values(answers)) {
		const selectedName = ans.selectedLabel
			? `${ans.selectedLabel} (${ans.selected})`
			: ans.selected;
		const header =
			ans.type === 'noul'
				? `  • ${ans.id} [noul]: P(true)=${((ans.numericValue ?? 0) * 100).toFixed(1)}%`
				: `  • ${ans.id} [${ans.type}]: ${selectedName} (conf ${(ans.confidence * 100).toFixed(1)}%)`;
		console.log(header);

		for (const score of ans.topScores) {
			const marker = score.key === ans.selected ? '*' : ' ';
			const label = score.label ? `${score.label} [${score.key}]` : score.key;
			console.log(`     ${marker} ${renderBar(score.probability)}  ${label}`);
		}
	}
}

function printTrace(event: AiTraceEvent, full: boolean): void {
	const divider = '─'.repeat(76);
	console.log(divider);
	const shortTrace = event.traceId.slice(0, 12);
	const parentHint = event.parentSpanId ? ` (parent:${event.parentSpanId.slice(0, 8)})` : '';

	if (event.kind === 'decision.intent_router') {
		const status =
			event.outcome === 'execute'
				? `EXECUTE ${event.action?.type} -> ${event.action?.target.kind} "${event.action?.target.label}"`
				: `ESCALATE (${event.reason ?? 'unknown'})`;
		console.log(
			`[${event.timestamp}] SYSTEM 1 · intent-router · trace:${shortTrace}${parentHint} · ${event.latencyMs}ms · ${event.model}`
		);
		console.log(`Outcome: ${status}`);
		console.log(
			`Policy:  minConfidence=${event.policy.minConfidence}, maxAmbiguity=${event.policy.maxAmbiguity}`
		);
		console.log(`Prompt:  ${JSON.stringify(event.prompt)}`);
		printAnswers(event.answers);
		if (event.error) {
			console.log(`Error:   ${event.error}`);
		}
		if (full && event.inputContext) {
			console.log('Input Context:');
			for (const line of event.inputContext.split('\n')) {
				console.log(`  | ${line}`);
			}
		}
		return;
	}

	if (event.kind === 'decision.form_assist') {
		console.log(
			`[${event.timestamp}] SYSTEM 1 · form-assist (${event.target}) · ${event.latencyMs}ms · ${event.model}`
		);
		console.log(`Title:   ${JSON.stringify(event.title)} -> status=${event.status}`);
		if (event.suggested) {
			console.log(
				`Result:  category=${event.suggested.categoryName ?? 'none'}, focus=${event.suggested.focusLevel ?? 'none'}, minutes=${event.suggested.estimatedMinutes ?? 'none'}`
			);
		}
		printAnswers(event.answers);
		if (event.error) {
			console.log(`Error:   ${event.error}`);
		}
		return;
	}

	// llm.chat
	const status = event.error ? 'ERROR' : event.mutated ? 'OK (mutated)' : 'OK';
	console.log(
		`[${event.timestamp}] SYSTEM 2 · llm-chat · trace:${shortTrace}${parentHint} · ${event.latencyMs}ms · ${event.model} (${event.usage.inputTokens}in/${event.usage.outputTokens}out tok)`
	);
	console.log(`Outcome: ${status} · turns=${event.turnCount} · thinking=${event.enableThinking}`);
	console.log(`Prompt:  ${JSON.stringify(event.lastUserPrompt)}`);
	if (event.toolCalls.length > 0) {
		console.log('Tools:');
		for (const tc of event.toolCalls) {
			const flag = tc.isError ? 'ERROR' : 'OK';
			console.log(
				`  • ${tc.toolName} [${flag}, ${tc.durationMs}ms] input=${JSON.stringify(tc.input)}`
			);
			if (tc.summary && (full || tc.isError)) {
				console.log(`    -> ${tc.summary}`);
			}
		}
	}
	if (event.error) {
		console.log(`Error:   ${event.error}`);
	}
	if (full && event.assistantText) {
		console.log(`Reply:   ${event.assistantText}`);
	}
}

async function main(): Promise<void> {
	const opts = parseArgs(process.argv.slice(2));
	let raw: string;
	try {
		raw = await readFile(opts.file, 'utf8');
	} catch {
		console.log(`No trace file found at ${opts.file}. Run a Cmd+K command or Form Assist first.`);
		return;
	}

	const kindMap: Record<NonNullable<CliOptions['kind']>, AiTraceEvent['kind']> = {
		router: 'decision.intent_router',
		form: 'decision.form_assist',
		chat: 'llm.chat'
	};

	const events: AiTraceEvent[] = [];
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			events.push(JSON.parse(trimmed) as AiTraceEvent);
		} catch {
			// Skip malformed lines
		}
	}

	const filtered = events.filter((ev) => {
		if (opts.kind && ev.kind !== kindMap[opts.kind]) return false;
		if (opts.only === 'escalations') {
			return ev.kind === 'decision.intent_router' && ev.outcome === 'escalate';
		}
		if (opts.only === 'errors') {
			return Boolean(ev.error) || (ev.kind === 'llm.chat' && ev.toolCalls.some((t) => t.isError));
		}
		return true;
	});

	const slice = filtered.slice(-opts.last);
	console.log(
		`Showing ${slice.length} of ${filtered.length} matching traces (${events.length} total) from ${opts.file}`
	);

	for (const ev of slice) {
		printTrace(ev, opts.full);
	}
}

void main();
