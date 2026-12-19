import { formatTraceForConsole } from './format.js';
import type { AiTraceEvent, AiTraceSink } from './types.js';

export class ConsoleTraceSink implements AiTraceSink {
	readonly id = 'console';

	record(event: AiTraceEvent): void {
		console.info(formatTraceForConsole(event));
	}
}
