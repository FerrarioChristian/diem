import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { users } from '#lib/server/db/schema.js';
import {
	API_TOKEN_SCOPES,
	createApiToken,
	type ApiTokenScope
} from '#lib/server/services/api-token.service.js';
import { DEMO_USERNAME } from '#lib/server/services/demo-seeder.service.js';

const { values, positionals } = parseArgs({
	args: Bun.argv.slice(2),
	allowPositionals: true,
	options: {
		name: { type: 'string', short: 'n' },
		scopes: { type: 'string', short: 's' },
		'expires-days': { type: 'string', short: 'e' }
	}
});

const tokenName = (values.name || positionals[0] || 'MCP Demo Read Token').trim();
const validScopeSet = new Set<string>(API_TOKEN_SCOPES);
const requestedScopes: ApiTokenScope[] = values.scopes
	? values.scopes
			.split(',')
			.map((s) => s.trim())
			.filter((s): s is ApiTokenScope => validScopeSet.has(s))
	: ['read'];

if (requestedScopes.length === 0) {
	console.error(
		`Invalid --scopes "${values.scopes}". Valid scopes: ${API_TOKEN_SCOPES.join(', ')}`
	);
	process.exit(1);
}

let expiresAt: Date | null = null;
if (values['expires-days']) {
	const days = Number(values['expires-days']);
	if (!Number.isFinite(days) || days <= 0) {
		console.error(
			`Invalid --expires-days "${values['expires-days']}". Expected a positive number.`
		);
		process.exit(1);
	}
	expiresAt = new Date(Date.now() + days * 86_400_000);
}

const [demoUser] = await db
	.select({ id: users.id, username: users.username })
	.from(users)
	.where(eq(users.username, DEMO_USERNAME))
	.limit(1);

if (!demoUser) {
	console.error(
		`User "@${DEMO_USERNAME}" not found in DB. Log in once as @${DEMO_USERNAME} or run db:seed first.`
	);
	process.exit(1);
}

const created = await createApiToken({
	userId: demoUser.id,
	name: tokenName,
	scopes: requestedScopes,
	expiresAt
});

console.log(`Created PAT for @${demoUser.username}:`);
console.log(`  id:      ${created.id}`);
console.log(`  name:    ${created.name}`);
console.log(`  scopes:  ${created.scopes.join(', ')}`);
console.log(`  expires: ${created.expiresAt ? created.expiresAt.toISOString() : 'never'}`);
console.log(`  token:   ${created.token}`);
console.log('');
console.log('Save this token now (it will not be shown again).');
process.exit(0);
