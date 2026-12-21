import { describe, expect, it } from 'bun:test';
import { validateAiEndpointUrl } from '#lib/domain/ai/url-guard.js';
import { SecretDecryptionError, decryptSecret, encryptSecret } from '#lib/server/crypto/secrets.js';
import { sanitizeUpstreamError } from '#lib/server/ai/sanitize-error.js';

const TEST_HEX_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OTHER_HEX_KEY = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('secrets crypto (AES-256-GCM)', () => {
	it('round-trips plaintext secrets with unique IVs per encryption', () => {
		const secret = 'tt_pat_super_secret_token_12345';
		const enc1 = encryptSecret(secret, TEST_HEX_KEY);
		const enc2 = encryptSecret(secret, TEST_HEX_KEY);

		expect(enc1).not.toBe(enc2);
		expect(enc1.startsWith('v1:')).toBe(true);
		expect(decryptSecret(enc1, TEST_HEX_KEY)).toBe(secret);
		expect(decryptSecret(enc2, TEST_HEX_KEY)).toBe(secret);
	});

	it('rejects tampered ciphertext or wrong decryption key', () => {
		const enc = encryptSecret('AIzaSyExampleKey1234567890', TEST_HEX_KEY);
		const parts = enc.split(':');
		const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}A`;

		expect(() => decryptSecret(tampered, TEST_HEX_KEY)).toThrow(SecretDecryptionError);
		expect(() => decryptSecret(enc, OTHER_HEX_KEY)).toThrow(SecretDecryptionError);
		expect(() => decryptSecret('invalid-payload', TEST_HEX_KEY)).toThrow(SecretDecryptionError);
	});
});

describe('validateAiEndpointUrl (SSRF & URL guard)', () => {
	it('allows public HTTPS and self-hosted localhost / LAN endpoints', () => {
		expect(validateAiEndpointUrl('https://api.openai.com/v1/')).toEqual({
			ok: true,
			normalized: 'https://api.openai.com/v1'
		});
		expect(validateAiEndpointUrl('http://192.168.0.3:8080/v1').ok).toBe(true);
		expect(validateAiEndpointUrl('http://127.0.0.1:3001/mcp').ok).toBe(true);
		expect(validateAiEndpointUrl('http://localhost:11434/v1').ok).toBe(true);
	});

	it('rejects non-HTTP protocols, embedded credentials, and cloud metadata endpoints', () => {
		expect(validateAiEndpointUrl('file:///etc/passwd').ok).toBe(false);
		expect(validateAiEndpointUrl('javascript:alert(1)').ok).toBe(false);
		expect(validateAiEndpointUrl('http://user:pass@192.168.0.3:8080/v1').ok).toBe(false);
		expect(validateAiEndpointUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
		expect(validateAiEndpointUrl('http://metadata.google.internal/computeMetadata/v1/').ok).toBe(
			false
		);
		expect(validateAiEndpointUrl('http://metadata.google.internal./computeMetadata/v1/').ok).toBe(
			false
		);
		expect(validateAiEndpointUrl('http://100.100.100.200/latest/meta-data/').ok).toBe(false);
		expect(validateAiEndpointUrl('http://[::ffff:0.0.0.0]:8080/v1').ok).toBe(false);
		expect(validateAiEndpointUrl('http://[::169.254.169.254]/latest/meta-data/').ok).toBe(false);
		expect(validateAiEndpointUrl('http://[64:ff9b::169.254.169.254]/latest/meta-data/').ok).toBe(
			false
		);
		expect(validateAiEndpointUrl('http://0.0.0.0:8080/v1').ok).toBe(false);
		expect(validateAiEndpointUrl('http://[fe80::1]:8080/v1').ok).toBe(false);
		expect(validateAiEndpointUrl('http://[fe8::1]:8080/v1').ok).toBe(false);
	});
});

describe('sanitizeUpstreamError', () => {
	it('redacts Bearer tokens, PATs, and provider API keys from error messages', () => {
		const raw = new Error(
			'Request failed with Authorization: Bearer secret_abc123 and key=AIzaSy1234567890abcdefghij and tt_pat_xyz789 and https://api.example.com?key=secret999'
		);
		const sanitized = sanitizeUpstreamError(raw);

		expect(sanitized).not.toContain('secret_abc123');
		expect(sanitized).not.toContain('AIzaSy1234567890abcdefghij');
		expect(sanitized).not.toContain('tt_pat_xyz789');
		expect(sanitized).not.toContain('secret999');
		expect(sanitized).toContain('[REDACTED]');
	});
});
