import { z } from 'zod';
import { isValidTimeZone } from './common.js';

export const loginSchema = z.object({
	username: z.string().trim().min(1, 'Username is required').max(64),
	password: z.string().min(1, 'Password is required').max(128)
});

export const registerSchema = z
	.object({
		username: z
			.string()
			.trim()
			.min(3, 'Username must be at least 3 characters')
			.max(40, 'Username must be at most 40 characters')
			.regex(/^[a-zA-Z0-9._-]+$/, 'Only letters, numbers, dots, hyphens, and underscores allowed'),
		password: z.string().min(6, 'Password must be at least 6 characters').max(128),
		confirmPassword: z.string().min(1, 'Please confirm your password'),
		timezone: z
			.string()
			.trim()
			.min(1)
			.max(64)
			.refine(isValidTimeZone, 'Invalid IANA timezone')
			.optional()
			.default('Europe/Rome')
	})
	.refine((data) => data.password === data.confirmPassword, {
		message: 'Passwords do not match',
		path: ['confirmPassword']
	});

export const changePasswordSchema = z
	.object({
		currentPassword: z.string().min(1, 'Current password is required').max(128),
		newPassword: z.string().min(6, 'Password must be at least 6 characters').max(128),
		confirmPassword: z.string().min(1, 'Please confirm your password')
	})
	.refine((data) => data.newPassword === data.confirmPassword, {
		message: 'Passwords do not match',
		path: ['confirmPassword']
	});
