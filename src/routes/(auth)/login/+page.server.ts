import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { loginSchema } from '#lib/schemas/auth.js';
import { authenticateUser } from '#lib/server/services/auth.service.js';
import { ensureDemoUserSeeded } from '#lib/server/services/demo-seeder.service.js';
import { createSession, setSessionCookie } from '#lib/server/auth/session.js';
import * as m from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ url }) => {
	return {
		loggedOut: url.searchParams.get('loggedOut') === '1'
	};
};

export const actions: Actions = {
	login: async ({ request, cookies }) => {
		const formData = await request.formData();
		const parsed = loginSchema.safeParse({
			username: formData.get('username'),
			password: formData.get('password')
		});

		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0]?.message ?? m.form_error_invalid_input(),
				username: String(formData.get('username') ?? '')
			});
		}

		const user = await authenticateUser(parsed.data.username, parsed.data.password);
		if (!user) {
			return fail(400, {
				error: 'INVALID_CREDENTIALS',
				username: parsed.data.username
			});
		}

		const { token, expiresAt } = await createSession(user.id);
		setSessionCookie(cookies, token, expiresAt);
		throw redirect(303, '/');
	},

	demo: async ({ cookies }) => {
		const demoUser = await ensureDemoUserSeeded();
		const { token, expiresAt } = await createSession(demoUser.id);
		setSessionCookie(cookies, token, expiresAt);
		throw redirect(303, '/');
	}
};
