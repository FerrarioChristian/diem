import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { userAiSettings, type UserAiSettings } from '#lib/server/db/schema.js';
import {
	MissingEncryptionKeyError,
	SecretDecryptionError,
	decryptSecret,
	encryptSecret
} from '#lib/server/crypto/secrets.js';
import type { AiSettingsPatch, UserAiSettingsView } from '#lib/schemas/ai.js';

export const DEFAULT_LLM_BASE_URL = 'http://192.168.0.3:8080/v1';
export const DEFAULT_LLM_MODEL = 'gemma-4-12b-it-Q4_K_M';
export const DEFAULT_MCP_URL = 'http://127.0.0.1:3001/mcp';
export const DEFAULT_DECISION_MODEL = 'gemini-decision-2';

export interface DecryptedUserAiSettings {
	llmUseCustom: boolean;
	llmBaseUrl: string | null;
	llmModel: string | null;
	llmApiKey: string | null;
	llmEnableThinking: boolean;
	mcpUseCustomUrl: boolean;
	mcpUrl: string | null;
	mcpToken: string | null;
	mcpTokenPrefix: string | null;
	decisionUseCustom: boolean;
	decisionModel: string | null;
	decisionApiKey: string | null;
}

export interface ServerAiDefaults {
	llmBaseUrl: string;
	llmModel: string;
	llmApiKey: string;
	llmEnableThinking: boolean;
	mcpUrl: string;
	mcpToken: string;
	decisionApiKey: string;
	decisionModel: string;
}

export function getServerAiDefaults(): ServerAiDefaults {
	const envThinking = process.env.AI_ENABLE_THINKING;
	return {
		llmBaseUrl: (process.env.AI_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL).replace(/\/+$/, ''),
		llmModel: process.env.AI_MODEL?.trim() || DEFAULT_LLM_MODEL,
		llmApiKey: process.env.AI_API_KEY?.trim() || '',
		llmEnableThinking: envThinking === 'true' || envThinking === '1',
		mcpUrl: (process.env.AI_MCP_URL?.trim() || DEFAULT_MCP_URL).replace(/\/+$/, ''),
		mcpToken: process.env.AI_MCP_TOKEN?.trim() || '',
		decisionApiKey: process.env.GEMINI_API_KEY?.trim() || '',
		decisionModel: process.env.DECISION_MODEL?.trim() || DEFAULT_DECISION_MODEL
	};
}

function safeDecrypt(encrypted: string | null | undefined): string | null {
	if (!encrypted) return null;
	try {
		return decryptSecret(encrypted);
	} catch (err) {
		if (err instanceof MissingEncryptionKeyError) {
			throw err;
		}
		console.error('[ai-settings] Failed to decrypt stored secret:', err);
		return null;
	}
}

function canDecryptSecret(encrypted: string | null | undefined): boolean {
	if (!encrypted) return true;
	try {
		decryptSecret(encrypted);
		return true;
	} catch (err) {
		if (err instanceof MissingEncryptionKeyError) {
			throw err;
		}
		if (err instanceof SecretDecryptionError) {
			return false;
		}
		return false;
	}
}

function deriveTokenPrefix(rawToken: string): string {
	return rawToken.length > 12 ? `${rawToken.slice(0, 12)}…` : `${rawToken.slice(0, 4)}…`;
}

function rowToView(row: UserAiSettings | undefined): UserAiSettingsView {
	const defaults = getServerAiDefaults();
	return {
		llm: {
			useCustom: row?.llmUseCustom ?? false,
			baseUrl: row?.llmBaseUrl ?? '',
			model: row?.llmModel ?? '',
			enableThinking: row?.llmEnableThinking ?? false,
			hasApiKey: Boolean(row?.llmApiKeyEnc),
			decryptionFailed: row?.llmApiKeyEnc ? !canDecryptSecret(row.llmApiKeyEnc) : false
		},
		mcp: {
			useCustomUrl: row?.mcpUseCustomUrl ?? false,
			url: row?.mcpUrl ?? '',
			hasToken: Boolean(row?.mcpTokenEnc),
			tokenPrefix: row?.mcpTokenPrefix ?? null,
			decryptionFailed: row?.mcpTokenEnc ? !canDecryptSecret(row.mcpTokenEnc) : false
		},
		decision: {
			useCustom: row?.decisionUseCustom ?? false,
			model: row?.decisionModel ?? '',
			hasApiKey: Boolean(row?.decisionApiKeyEnc),
			decryptionFailed: row?.decisionApiKeyEnc ? !canDecryptSecret(row.decisionApiKeyEnc) : false
		},
		serverDefaults: {
			llmBaseUrl: defaults.llmBaseUrl,
			llmModel: defaults.llmModel,
			mcpUrl: defaults.mcpUrl,
			hasDecisionDefault: Boolean(defaults.decisionApiKey),
			decisionModel: defaults.decisionModel
		}
	};
}

async function loadSettingsRow(userId: string): Promise<UserAiSettings | undefined> {
	const [row] = await db
		.select()
		.from(userAiSettings)
		.where(eq(userAiSettings.userId, userId))
		.limit(1);
	return row;
}

/**
 * Returns the non-sensitive AI settings view for `userId` (secrets are never returned).
 */
export async function getUserAiSettingsView(userId: string): Promise<UserAiSettingsView> {
	const row = await loadSettingsRow(userId);
	return rowToView(row);
}

/**
 * Returns decrypted AI settings for `userId` — server-only, for executing AI / MCP calls.
 */
export async function getDecryptedUserAiSettings(userId: string): Promise<DecryptedUserAiSettings> {
	const row = await loadSettingsRow(userId);
	return {
		llmUseCustom: row?.llmUseCustom ?? false,
		llmBaseUrl: row?.llmBaseUrl ?? null,
		llmModel: row?.llmModel ?? null,
		llmApiKey: safeDecrypt(row?.llmApiKeyEnc),
		llmEnableThinking: row?.llmEnableThinking ?? false,
		mcpUseCustomUrl: row?.mcpUseCustomUrl ?? false,
		mcpUrl: row?.mcpUrl ?? null,
		mcpToken: safeDecrypt(row?.mcpTokenEnc),
		mcpTokenPrefix: row?.mcpTokenPrefix ?? null,
		decisionUseCustom: row?.decisionUseCustom ?? false,
		decisionModel: row?.decisionModel ?? null,
		decisionApiKey: safeDecrypt(row?.decisionApiKeyEnc)
	};
}

/**
 * Updates one section (`llm`, `mcp`, or `decision`) of `userId`'s persisted AI settings.
 * Secrets are encrypted at rest with AES-256-GCM before being written to PostgreSQL.
 */
export async function updateUserAiSettings(
	userId: string,
	patch: AiSettingsPatch
): Promise<UserAiSettingsView> {
	const existing = await loadSettingsRow(userId);
	const now = new Date();

	const next: typeof userAiSettings.$inferInsert = {
		userId,
		llmUseCustom: existing?.llmUseCustom ?? false,
		llmBaseUrl: existing?.llmBaseUrl ?? null,
		llmModel: existing?.llmModel ?? null,
		llmApiKeyEnc: existing?.llmApiKeyEnc ?? null,
		llmEnableThinking: existing?.llmEnableThinking ?? false,
		mcpUseCustomUrl: existing?.mcpUseCustomUrl ?? false,
		mcpUrl: existing?.mcpUrl ?? null,
		mcpTokenEnc: existing?.mcpTokenEnc ?? null,
		mcpTokenPrefix: existing?.mcpTokenPrefix ?? null,
		decisionUseCustom: existing?.decisionUseCustom ?? false,
		decisionModel: existing?.decisionModel ?? null,
		decisionApiKeyEnc: existing?.decisionApiKeyEnc ?? null,
		updatedAt: now
	};

	if (patch.section === 'llm') {
		if (patch.reset) {
			next.llmUseCustom = false;
			next.llmBaseUrl = null;
			next.llmModel = null;
			next.llmApiKeyEnc = null;
			next.llmEnableThinking = false;
		} else {
			if (patch.useCustom !== undefined) next.llmUseCustom = patch.useCustom;
			if (patch.baseUrl !== undefined) next.llmBaseUrl = patch.baseUrl;
			if (patch.model !== undefined) next.llmModel = patch.model;
			if (patch.enableThinking !== undefined) next.llmEnableThinking = patch.enableThinking;
			if (patch.clearApiKey) {
				next.llmApiKeyEnc = null;
			} else if (patch.apiKey) {
				next.llmApiKeyEnc = encryptSecret(patch.apiKey);
			}
		}
	} else if (patch.section === 'mcp') {
		if (patch.reset) {
			next.mcpUseCustomUrl = false;
			next.mcpUrl = null;
			next.mcpTokenEnc = null;
			next.mcpTokenPrefix = null;
		} else {
			if (patch.useCustomUrl !== undefined) next.mcpUseCustomUrl = patch.useCustomUrl;
			if (patch.url !== undefined) next.mcpUrl = patch.url;
			if (patch.clearToken) {
				next.mcpTokenEnc = null;
				next.mcpTokenPrefix = null;
			} else if (patch.token) {
				next.mcpTokenEnc = encryptSecret(patch.token);
				next.mcpTokenPrefix = deriveTokenPrefix(patch.token);
			}
		}
	} else if (patch.section === 'decision') {
		if (patch.reset) {
			next.decisionUseCustom = false;
			next.decisionModel = null;
			next.decisionApiKeyEnc = null;
		} else {
			if (patch.useCustom !== undefined) next.decisionUseCustom = patch.useCustom;
			if (patch.model !== undefined) next.decisionModel = patch.model;
			if (patch.clearApiKey) {
				next.decisionApiKeyEnc = null;
			} else if (patch.apiKey) {
				next.decisionApiKeyEnc = encryptSecret(patch.apiKey);
			}
		}
	}

	const [saved] = await db
		.insert(userAiSettings)
		.values(next)
		.onConflictDoUpdate({
			target: userAiSettings.userId,
			set: {
				llmUseCustom: next.llmUseCustom,
				llmBaseUrl: next.llmBaseUrl,
				llmModel: next.llmModel,
				llmApiKeyEnc: next.llmApiKeyEnc,
				llmEnableThinking: next.llmEnableThinking,
				mcpUseCustomUrl: next.mcpUseCustomUrl,
				mcpUrl: next.mcpUrl,
				mcpTokenEnc: next.mcpTokenEnc,
				mcpTokenPrefix: next.mcpTokenPrefix,
				decisionUseCustom: next.decisionUseCustom,
				decisionModel: next.decisionModel,
				decisionApiKeyEnc: next.decisionApiKeyEnc,
				updatedAt: now
			}
		})
		.returning();

	return rowToView(saved);
}
