import { redirect } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import type { Handle } from '@sveltejs/kit/hooks';
import { deLocalizeUrl, getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import {
	deleteSessionCookie,
	SESSION_COOKIE_NAME,
	setSessionCookie,
	validateSessionToken
} from '#lib/server/auth/session.js';

const PUBLIC_PATHS = new Set(['/login', '/register']);

const CSP_REPORT_ONLY = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob:",
	"font-src 'self' data:",
	"connect-src 'self'",
	"object-src 'none'",
	"base-uri 'self'",
	"frame-ancestors 'self'"
].join('; ');

const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set(
		'Permissions-Policy',
		'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
	);
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
	response.headers.set('Content-Security-Policy-Report-Only', CSP_REPORT_ONLY);

	const isHttps =
		event.url.protocol === 'https:' || event.request.headers.get('x-forwarded-proto') === 'https';
	if (isHttps) {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}

	return response;
};

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

const handleAuth: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE_NAME);

	if (token) {
		const { session, user } = await validateSessionToken(token);
		if (session && user) {
			if (session.renewed) {
				setSessionCookie(event.cookies, token, session.expiresAt);
			}
			event.locals.user = user;
			event.locals.sessionId = session.id;
		} else {
			deleteSessionCookie(event.cookies);
			event.locals.user = null;
			event.locals.sessionId = null;
		}
	} else {
		event.locals.user = null;
		event.locals.sessionId = null;
	}

	const pathname = deLocalizeUrl(event.url).pathname;
	const isPublic = PUBLIC_PATHS.has(pathname);

	if (!event.locals.user && !isPublic) {
		if (pathname.startsWith('/api/')) {
			return new Response(JSON.stringify({ error: 'Unauthorized' }), {
				status: 401,
				headers: { 'content-type': 'application/json' }
			});
		}
		throw redirect(303, '/login');
	}

	if (event.locals.user && isPublic) {
		throw redirect(303, '/');
	}

	return resolve(event);
};

export const handle: Handle = sequence(handleSecurityHeaders, handleParaglide, handleAuth);
