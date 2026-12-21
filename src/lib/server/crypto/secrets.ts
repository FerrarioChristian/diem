import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const FORMAT_VERSION = 'v1';

let devFallbackWarned = false;

export class MissingEncryptionKeyError extends Error {
	constructor() {
		super('AI_SETTINGS_ENCRYPTION_KEY is required in production to encrypt stored AI credentials.');
		this.name = 'MissingEncryptionKeyError';
	}
}

export class SecretDecryptionError extends Error {
	constructor(message = 'Failed to decrypt stored secret') {
		super(message);
		this.name = 'SecretDecryptionError';
	}
}

/**
 * Derives a 32-byte AES-256 key from `rawKey`.
 * Accepts a 64-char hex string, a 32-byte base64 string, or any arbitrary passphrase (SHA-256 hashed).
 */
export function deriveEncryptionKey(rawKey: string): Buffer {
	const trimmed = rawKey.trim();
	if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
		return Buffer.from(trimmed, 'hex');
	}
	const base64Buf = Buffer.from(trimmed, 'base64');
	if (base64Buf.length === 32 && base64Buf.toString('base64') === trimmed) {
		return base64Buf;
	}
	return createHash('sha256').update(trimmed, 'utf8').digest();
}

function resolveRuntimeKey(keyOverride?: string): Buffer {
	const configured = keyOverride ?? process.env.AI_SETTINGS_ENCRYPTION_KEY;
	if (configured && configured.trim().length > 0) {
		return deriveEncryptionKey(configured);
	}

	if (process.env.NODE_ENV === 'production') {
		throw new MissingEncryptionKeyError();
	}

	if (!devFallbackWarned) {
		devFallbackWarned = true;
		console.warn(
			'[security] AI_SETTINGS_ENCRYPTION_KEY is not set; using a development-only derived key. Set AI_SETTINGS_ENCRYPTION_KEY before deploying to production.'
		);
	}

	const devSeed = process.env.DATABASE_URL || 'timetrack-local-dev-ai-settings-key';
	return createHash('sha256').update(`timetrack-dev:${devSeed}`, 'utf8').digest();
}

/**
 * Encrypts a UTF-8 plaintext secret using AES-256-GCM with a fresh 96-bit random IV.
 * Output format: `v1:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>`.
 */
export function encryptSecret(plaintext: string, keyOverride?: string): string {
	const key = resolveRuntimeKey(keyOverride);
	const iv = randomBytes(IV_LENGTH_BYTES);
	const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });

	const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	const authTag = cipher.getAuthTag();

	return [
		FORMAT_VERSION,
		iv.toString('base64url'),
		authTag.toString('base64url'),
		encrypted.toString('base64url')
	].join(':');
}

/**
 * Decrypts a secret produced by `encryptSecret`. Throws `SecretDecryptionError` if tampered or invalid.
 */
export function decryptSecret(payload: string, keyOverride?: string): string {
	const parts = payload.split(':');
	if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
		throw new SecretDecryptionError('Unsupported encrypted secret format');
	}

	const [, ivB64, tagB64, dataB64] = parts;
	const iv = Buffer.from(ivB64, 'base64url');
	const authTag = Buffer.from(tagB64, 'base64url');
	const ciphertext = Buffer.from(dataB64, 'base64url');

	if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
		throw new SecretDecryptionError('Invalid encrypted secret envelope');
	}

	try {
		const key = resolveRuntimeKey(keyOverride);
		const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });
		decipher.setAuthTag(authTag);
		const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
		return decrypted.toString('utf8');
	} catch (err) {
		if (err instanceof MissingEncryptionKeyError) {
			throw err;
		}
		throw new SecretDecryptionError();
	}
}
