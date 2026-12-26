import {
	validateApiToken,
	type ApiTokenScope,
	type ValidatedApiToken
} from '#lib/server/services/api-token.service.js';

/**
 * Resolves the authenticated TimeTrack user and scopes from `TIMETRACK_TOKEN`.
 * Used by the stdio MCP server at startup so `userId` is never a tool parameter.
 */
export async function resolveMcpAuthFromEnv(): Promise<ValidatedApiToken> {
	const rawToken = process.env.TIMETRACK_TOKEN?.trim();
	if (!rawToken) {
		throw new Error(
			'TIMETRACK_TOKEN is not set. Generate a @demo token with `bun mcp/scripts/create-demo-token.ts`.'
		);
	}

	const auth = await validateApiToken(rawToken);
	if (!auth) {
		throw new Error('TIMETRACK_TOKEN is invalid, expired, or revoked.');
	}

	return auth;
}

/**
 * Checks whether the resolved token grants the required scope.
 */
export function hasScope(auth: ValidatedApiToken, scope: ApiTokenScope): boolean {
	return auth.scopes.includes(scope);
}

/**
 * Resolves auth and enforces `scope`, returning a ready-to-return MCP error result when missing.
 */
export function requireScope(getAuth: () => ValidatedApiToken, scope: ApiTokenScope) {
	const auth = getAuth();
	if (!hasScope(auth, scope)) {
		return {
			ok: false as const,
			errorResult: {
				isError: true as const,
				content: [
					{
						type: 'text' as const,
						text: `[FORBIDDEN] Token lacks the "${scope}" scope.`
					}
				]
			}
		};
	}
	return { ok: true as const, auth };
}
