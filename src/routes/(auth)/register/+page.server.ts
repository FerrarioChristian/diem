import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import { registerSchema } from '#lib/schemas/auth.js';
import { registerUser } from '#lib/server/services/auth.service.js';
import { createSession, setSessionCookie } from '#lib/server/auth/session.js';
import * as m from '#lib/paraglide/messages.js';

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const formData = await request.formData();
		const parsed = registerSchema.safeParse({
			username: formData.get('username'),
			password: formData.get('password'),
			confirmPassword: formData.get('confirmPassword'),
			timezone: formData.get('timezone') || 'Europe/Rome'
		});

		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input(),
				username: String(formData.get('username') ?? '')
			});
		}

		const result = await registerUser({
			username: parsed.data.username,
			password: parsed.data.password,
			timezone: parsed.data.timezone
		});

		if (!result.ok) {
			return fail(409, {
				error: 'USERNAME_TAKEN',
				username: parsed.data.username
			});
		}

		const { token, expiresAt } = await createSession(result.user.id);
		setSessionCookie(cookies, token, expiresAt);
		throw redirect(303, '/');
	}
};
