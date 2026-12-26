import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { apiTokens, users } from '#lib/server/db/schema.js';
import type { SessionUser } from '#lib/server/auth/session.js';

export const API_TOKEN_PREFIX = 'tt_pat_';
export const API_TOKEN_SCOPES = ['read', 'plan', 'timer'] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

export interface ValidatedApiToken {
	tokenId: string;
	user: SessionUser;
	scopes: ApiTokenScope[];
}

const VALID_SCOPE_SET = new Set<string>(API_TOKEN_SCOPES);
const LAST_USED_DEBOUNCE_MS = 5 * 60 * 1000;

function normalizeScopes(rawScopes: string[]): ApiTokenScope[] {
	return rawScopes.filter((s): s is ApiTokenScope => VALID_SCOPE_SET.has(s));
}

export function hashApiToken(rawToken: string): string {
	return createHash('sha256').update(rawToken).digest('hex');
}

function generateRawApiToken(): string {
	return `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/**
 * Creates a new Personal Access Token for a user.
 * The plaintext `token` is returned once and only its SHA-256 hash is persisted.
 */
export async function createApiToken(params: {
	userId: string;
	name: string;
	scopes: ApiTokenScope[];
	expiresAt?: Date | null;
}): Promise<{
	id: string;
	token: string;
	tokenPrefix: string;
	name: string;
	scopes: string[];
	expiresAt: Date | null;
	createdAt: Date;
}> {
	const token = generateRawApiToken();
	const tokenPrefix = token.slice(0, API_TOKEN_PREFIX.length + 6);
	const tokenHash = hashApiToken(token);

	const [row] = await db
		.insert(apiTokens)
		.values({
			userId: params.userId,
			name: params.name.trim(),
			tokenPrefix,
			tokenHash,
			scopes: [...new Set(params.scopes)],
			expiresAt: params.expiresAt ?? null
		})
		.returning({
			id: apiTokens.id,
			tokenPrefix: apiTokens.tokenPrefix,
			name: apiTokens.name,
			scopes: apiTokens.scopes,
			expiresAt: apiTokens.expiresAt,
			createdAt: apiTokens.createdAt
		});

	return {
		...row,
		token
	};
}

/**
 * Validates a raw Personal Access Token and returns its owning user and scopes.
 * Returns null if the token is malformed, unknown, revoked, or expired.
 */
export async function validateApiToken(rawToken: string): Promise<ValidatedApiToken | null> {
	if (!rawToken || !rawToken.startsWith(API_TOKEN_PREFIX)) {
		return null;
	}

	const tokenHash = hashApiToken(rawToken);
	const rows = await db
		.select({
			tokenId: apiTokens.id,
			scopes: apiTokens.scopes,
			lastUsedAt: apiTokens.lastUsedAt,
			expiresAt: apiTokens.expiresAt,
			revokedAt: apiTokens.revokedAt,
			userId: users.id,
			username: users.username,
			timezone: users.timezone,
			wakeTime: users.wakeTime,
			bedTime: users.bedTime,
			sleepTargetMinutes: users.sleepTargetMinutes
		})
		.from(apiTokens)
		.innerJoin(users, eq(apiTokens.userId, users.id))
		.where(eq(apiTokens.tokenHash, tokenHash))
		.limit(1);

	const row = rows[0];
	if (!row || row.revokedAt) {
		return null;
	}

	const now = new Date();
	if (row.expiresAt && now >= row.expiresAt) {
		return null;
	}

	if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_DEBOUNCE_MS) {
		await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.tokenId));
	}

	return {
		tokenId: row.tokenId,
		scopes: normalizeScopes(row.scopes),
		user: {
			id: row.userId,
			username: row.username,
			timezone: row.timezone,
			wakeTime: row.wakeTime,
			bedTime: row.bedTime,
			sleepTargetMinutes: row.sleepTargetMinutes
		}
	};
}

/**
 * Lists non-secret metadata for all tokens owned by `userId`.
 */
export async function listApiTokens(userId: string) {
	return db
		.select({
			id: apiTokens.id,
			name: apiTokens.name,
			tokenPrefix: apiTokens.tokenPrefix,
			scopes: apiTokens.scopes,
			lastUsedAt: apiTokens.lastUsedAt,
			expiresAt: apiTokens.expiresAt,
			revokedAt: apiTokens.revokedAt,
			createdAt: apiTokens.createdAt
		})
		.from(apiTokens)
		.where(eq(apiTokens.userId, userId))
		.orderBy(desc(apiTokens.createdAt));
}

/**
 * Soft-revokes a token owned by `userId`. Returns true if a token was revoked.
 */
export async function revokeApiToken(userId: string, tokenId: string): Promise<boolean> {
	const updated = await db
		.update(apiTokens)
		.set({ revokedAt: new Date() })
		.where(
			and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt))
		)
		.returning({ id: apiTokens.id });

	return updated.length > 0;
}

/**
 * Permanently deletes a token owned by `userId`. Returns true if a row was removed.
 */
export async function deleteApiToken(userId: string, tokenId: string): Promise<boolean> {
	const deleted = await db
		.delete(apiTokens)
		.where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
		.returning({ id: apiTokens.id });

	return deleted.length > 0;
}
