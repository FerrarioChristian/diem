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

export const DEFAULT_LLM_BASE_URL = '';
export const DEFAULT_LLM_MODEL = '';
export const DEFAULT_MCP_URL = '';
export const DEFAULT_DECISION_MODEL = '';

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
	const now = new Date();
	const sectionSet: Partial<typeof userAiSettings.$inferInsert> = { updatedAt: now };

	if (patch.section === 'llm') {
		if (patch.reset) {
			sectionSet.llmUseCustom = false;
			sectionSet.llmBaseUrl = null;
			sectionSet.llmModel = null;
			sectionSet.llmApiKeyEnc = null;
			sectionSet.llmEnableThinking = false;
		} else {
			if (patch.useCustom !== undefined) sectionSet.llmUseCustom = patch.useCustom;
			if (patch.baseUrl !== undefined) sectionSet.llmBaseUrl = patch.baseUrl;
			if (patch.model !== undefined) sectionSet.llmModel = patch.model;
			if (patch.enableThinking !== undefined) sectionSet.llmEnableThinking = patch.enableThinking;
			if (patch.clearApiKey) {
				sectionSet.llmApiKeyEnc = null;
			} else if (patch.apiKey) {
				sectionSet.llmApiKeyEnc = encryptSecret(patch.apiKey);
			}
		}
	} else if (patch.section === 'mcp') {
		if (patch.reset) {
			sectionSet.mcpUseCustomUrl = false;
			sectionSet.mcpUrl = null;
			sectionSet.mcpTokenEnc = null;
			sectionSet.mcpTokenPrefix = null;
		} else {
			if (patch.useCustomUrl !== undefined) sectionSet.mcpUseCustomUrl = patch.useCustomUrl;
			if (patch.url !== undefined) sectionSet.mcpUrl = patch.url;
			if (patch.clearToken) {
				sectionSet.mcpTokenEnc = null;
				sectionSet.mcpTokenPrefix = null;
			} else if (patch.token) {
				sectionSet.mcpTokenEnc = encryptSecret(patch.token);
				sectionSet.mcpTokenPrefix = deriveTokenPrefix(patch.token);
			}
		}
	} else if (patch.section === 'decision') {
		if (patch.reset) {
			sectionSet.decisionUseCustom = false;
			sectionSet.decisionModel = null;
			sectionSet.decisionApiKeyEnc = null;
		} else {
			if (patch.useCustom !== undefined) sectionSet.decisionUseCustom = patch.useCustom;
			if (patch.model !== undefined) sectionSet.decisionModel = patch.model;
			if (patch.clearApiKey) {
				sectionSet.decisionApiKeyEnc = null;
			} else if (patch.apiKey) {
				sectionSet.decisionApiKeyEnc = encryptSecret(patch.apiKey);
			}
		}
	}

	// Atomic single-statement upsert updating ONLY the patched section's columns
	// so concurrent PATCH requests to different sections cannot overwrite each other.
	const [saved] = await db
		.insert(userAiSettings)
		.values({ userId, ...sectionSet })
		.onConflictDoUpdate({
			target: userAiSettings.userId,
			set: sectionSet
		})
		.returning();

	return rowToView(saved);
}
