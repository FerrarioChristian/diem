import { json } from '@sveltejs/kit';
import type { z } from 'zod';
import type { SessionUser } from '#lib/server/auth/session.js';
import { isValidUuid } from '#lib/schemas/common.js';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; response: Response };

export function requireApiUser(locals: { user: SessionUser | null }): ApiResult<SessionUser> {
	if (!locals.user) {
		return { ok: false, response: json({ error: 'Unauthorized' }, { status: 401 }) };
	}
	return { ok: true, data: locals.user };
}

export function requireUuidParam(value: string | undefined, label = 'id'): ApiResult<string> {
	if (!value || !isValidUuid(value)) {
		return { ok: false, response: json({ error: `Invalid ${label}` }, { status: 400 }) };
	}
	return { ok: true, data: value };
}

export async function parseJsonBody<S extends z.ZodType>(
	request: Request,
	schema: S,
	errorMessage?: string
): Promise<ApiResult<z.infer<S>>> {
	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return { ok: false, response: json({ error: 'Invalid JSON' }, { status: 400 }) };
	}

	const parsed = schema.safeParse(raw);
	if (!parsed.success) {
		return {
			ok: false,
			response: json(
				{ error: errorMessage ?? parsed.error.issues[0]?.message ?? 'Invalid input' },
				{ status: 400 }
			)
		};
	}

	return { ok: true, data: parsed.data };
}

export async function parseOptionalJsonBody<S extends z.ZodType>(
	request: Request,
	schema: S,
	fallback: z.infer<S>,
	errorMessage?: string
): Promise<ApiResult<z.infer<S>>> {
	const contentType = request.headers.get('content-type') ?? '';
	if (contentType && !contentType.includes('application/json')) {
		return { ok: true, data: fallback };
	}

	let text: string;
	try {
		text = await request.text();
	} catch {
		return { ok: false, response: json({ error: 'Invalid JSON' }, { status: 400 }) };
	}

	if (!text.trim()) {
		const parsedEmpty = schema.safeParse(fallback);
		if (!parsedEmpty.success) {
			return {
				ok: false,
				response: json(
					{ error: errorMessage ?? parsedEmpty.error.issues[0]?.message ?? 'Invalid input' },
					{ status: 400 }
				)
			};
		}
		return { ok: true, data: parsedEmpty.data };
	}

	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false, response: json({ error: 'Invalid JSON' }, { status: 400 }) };
	}

	const parsed = schema.safeParse(raw);
	if (!parsed.success) {
		return {
			ok: false,
			response: json(
				{ error: errorMessage ?? parsed.error.issues[0]?.message ?? 'Invalid input' },
				{ status: 400 }
			)
		};
	}

	return { ok: true, data: parsed.data };
}

export function parseFormJsonArray<T>(raw: FormDataEntryValue | null, fallback: T[] = []): T[] {
	if (!raw || typeof raw !== 'string') return fallback;
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as T[]) : fallback;
	} catch {
		return fallback;
	}
}

export function parseFormStringArray(raw: FormDataEntryValue | null): string[] {
	return parseFormJsonArray<unknown>(raw, []).filter((v): v is string => typeof v === 'string');
}

export function parsePaginationParams(
	url: URL,
	options?: { defaultLimit?: number; maxLimit?: number }
): { limit: number; offset: number } {
	const defaultLimit = options?.defaultLimit ?? 30;
	const maxLimit = options?.maxLimit ?? 100;
	const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
	const rawOffset = Number.parseInt(url.searchParams.get('offset') ?? '', 10);

	const limit =
		Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
	const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

	return { limit, offset };
}
