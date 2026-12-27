import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

let _client: Sql | null = null;
let _db: Database | null = null;

function resolveDatabaseUrl(): string | undefined {
	if (process.env.DATABASE_URL) {
		return process.env.DATABASE_URL;
	}
	try {
		const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
		const match = raw.match(/^\s*DATABASE_URL\s*=\s*["']?([^"'\r\n]+)["']?/m);
		if (match?.[1]) {
			return match[1].trim();
		}
	} catch {
		// No .env file present
	}
	return undefined;
}

function initDb(): { client: Sql; db: Database } {
	if (!_db || !_client) {
		const connectionString = resolveDatabaseUrl();
		if (!connectionString) {
			throw new Error('DATABASE_URL environment variable is not set');
		}
		_client = postgres(connectionString, {
			max: 10,
			idle_timeout: 20,
			connect_timeout: 10
		});
		_db = drizzle(_client, { schema });
	}
	return { client: _client, db: _db };
}

export function getPgClient(): Sql {
	return initDb().client;
}

export async function closeDb(): Promise<void> {
	if (_client) {
		const client = _client;
		_client = null;
		_db = null;
		await client.end({ timeout: 5 });
	}
}

export const db: Database = new Proxy({} as Database, {
	get(_target, prop, receiver) {
		const instance = initDb().db;
		const value = Reflect.get(instance, prop, receiver);
		return typeof value === 'function' ? value.bind(instance) : value;
	}
});
