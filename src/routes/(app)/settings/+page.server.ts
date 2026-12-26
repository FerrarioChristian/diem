import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import {
	API_TOKEN_SCOPES,
	createApiToken,
	deleteApiToken,
	listApiTokens,
	revokeApiToken,
	type ApiTokenScope
} from '#lib/server/services/api-token.service.js';
import * as m from '#lib/paraglide/messages.js';

function getCreateTokenSchema() {
	return z.object({
		name: z
			.string()
			.trim()
			.min(1, m.form_error_token_name_required())
			.max(80, m.form_error_token_name_too_long()),
		scopes: z
			.array(z.enum(API_TOKEN_SCOPES))
			.min(1, m.form_error_token_scope_required())
			.transform((arr) => [...new Set(arr)] as ApiTokenScope[]),
		expiresInDays: z.coerce.number().int().min(0).max(3650).optional()
	});
}

function getRevokeTokenSchema() {
	return z.object({
		tokenId: z.string().uuid(m.form_error_token_invalid_id())
	});
}

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	const tokens = await listApiTokens(user.id);

	return {
		tokens: tokens.map((t) => ({
			id: t.id,
			name: t.name,
			tokenPrefix: t.tokenPrefix,
			scopes: t.scopes,
			lastUsedAt: t.lastUsedAt ? t.lastUsedAt.toISOString() : null,
			expiresAt: t.expiresAt ? t.expiresAt.toISOString() : null,
			revokedAt: t.revokedAt ? t.revokedAt.toISOString() : null,
			createdAt: t.createdAt.toISOString()
		}))
	};
};

export const actions: Actions = {
	createToken: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();

		const parsed = getCreateTokenSchema().safeParse({
			name: fd.get('name'),
			scopes: fd.getAll('scopes'),
			expiresInDays: fd.get('expiresInDays') || 0
		});

		if (!parsed.success) {
			return fail(400, {
				action: 'createToken' as const,
				error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input()
			});
		}

		const expiresAt =
			parsed.data.expiresInDays && parsed.data.expiresInDays > 0
				? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
				: null;

		const created = await createApiToken({
			userId: user.id,
			name: parsed.data.name,
			scopes: parsed.data.scopes,
			expiresAt
		});

		return {
			action: 'createToken' as const,
			createdToken: {
				id: created.id,
				name: created.name,
				token: created.token,
				scopes: created.scopes
			}
		};
	},

	revokeToken: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();

		const parsed = getRevokeTokenSchema().safeParse({
			tokenId: fd.get('tokenId')
		});

		if (!parsed.success) {
			return fail(400, {
				action: 'revokeToken' as const,
				error: parsed.error.issues[0]?.message ?? m.form_error_token_invalid_id()
			});
		}

		const revoked = await revokeApiToken(user.id, parsed.data.tokenId);
		if (!revoked) {
			return fail(404, {
				action: 'revokeToken' as const,
				error: m.form_error_token_not_found_or_revoked()
			});
		}

		return {
			action: 'revokeToken' as const,
			revokedTokenId: parsed.data.tokenId
		};
	},

	deleteToken: async ({ locals, request }) => {
		const user = locals.user!;
		const fd = await request.formData();

		const parsed = getRevokeTokenSchema().safeParse({
			tokenId: fd.get('tokenId')
		});

		if (!parsed.success) {
			return fail(400, {
				action: 'deleteToken' as const,
				error: parsed.error.issues[0]?.message ?? m.form_error_token_invalid_id()
			});
		}

		const deleted = await deleteApiToken(user.id, parsed.data.tokenId);
		if (!deleted) {
			return fail(404, {
				action: 'deleteToken' as const,
				error: m.form_error_token_not_found()
			});
		}

		return {
			action: 'deleteToken' as const,
			deletedTokenId: parsed.data.tokenId
		};
	}
};
