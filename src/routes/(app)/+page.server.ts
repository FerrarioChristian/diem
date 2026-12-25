import type { PageServerLoad } from './$types';
import { getTodayCommandCenter } from '#lib/server/services/today.service.js';

export const load: PageServerLoad = async ({ locals }) => {
	const today = await getTodayCommandCenter(locals.user!);
	return { today };
};
