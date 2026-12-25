import { and, eq, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { authSessions, users, type User } from '#lib/server/db/schema.js';
import { hashPassword, verifyPassword } from '#lib/server/auth/password.js';

export async function findUserByUsername(username: string): Promise<User | null> {
	const normalized = username.trim().toLowerCase();
	const rows = await db.select().from(users).where(eq(users.username, normalized)).limit(1);
	return rows[0] ?? null;
}

export async function registerUser(input: {
	username: string;
	password: string;
	timezone?: string;
}): Promise<{ ok: true; user: User } | { ok: false; error: 'USERNAME_TAKEN' }> {
	const normalized = input.username.trim().toLowerCase();
	const existing = await findUserByUsername(normalized);
	if (existing) {
		return { ok: false, error: 'USERNAME_TAKEN' };
	}

	const passwordHash = await hashPassword(input.password);
	const [created] = await db
		.insert(users)
		.values({
			username: normalized,
			passwordHash,
			timezone: input.timezone?.trim() || 'Europe/Rome'
		})
		.returning();

	return { ok: true, user: created };
}

export async function authenticateUser(username: string, password: string): Promise<User | null> {
	const user = await findUserByUsername(username);
	if (!user) return null;

	const valid = await verifyPassword(password, user.passwordHash);
	return valid ? user : null;
}

export async function changeUserPassword(
	userId: string,
	input: {
		currentPassword: string;
		newPassword: string;
		currentSessionId?: string | null;
	}
): Promise<{ ok: true } | { ok: false; error: 'NOT_FOUND' | 'INVALID_CURRENT_PASSWORD' }> {
	const [user] = await db
		.select({ id: users.id, passwordHash: users.passwordHash })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	if (!user) return { ok: false, error: 'NOT_FOUND' };

	const valid = await verifyPassword(input.currentPassword, user.passwordHash);
	if (!valid) return { ok: false, error: 'INVALID_CURRENT_PASSWORD' };

	const nextHash = await hashPassword(input.newPassword);
	await db.transaction(async (tx) => {
		await tx.update(users).set({ passwordHash: nextHash }).where(eq(users.id, userId));
		await tx
			.delete(authSessions)
			.where(
				input.currentSessionId
					? and(eq(authSessions.userId, userId), ne(authSessions.id, input.currentSessionId))
					: eq(authSessions.userId, userId)
			);
	});

	return { ok: true };
}
