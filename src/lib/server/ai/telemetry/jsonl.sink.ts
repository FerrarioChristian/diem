import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AiTraceEvent, AiTraceSink } from './types.js';

/**
 * Append-only JSONL trace sink (1 JSON object per line).
 * Designed for local server-side debugging and exporting failed cases into the Eval Lab.
 */
export class JsonlFileTraceSink implements AiTraceSink {
	readonly id = 'file';
	private readonly filePath: string;
	private dirReadyPromise: Promise<void> | null = null;

	constructor(filePath: string) {
		this.filePath = filePath;
	}

	private ensureDir(): Promise<void> {
		if (!this.dirReadyPromise) {
			this.dirReadyPromise = mkdir(dirname(this.filePath), { recursive: true })
				.then(() => undefined)
				.catch((err) => {
					this.dirReadyPromise = null;
					throw err;
				});
		}
		return this.dirReadyPromise;
	}

	async record(event: AiTraceEvent): Promise<void> {
		await this.ensureDir();
		await appendFile(this.filePath, `${JSON.stringify(event)}\n`, 'utf8');
	}
}
