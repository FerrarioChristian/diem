import type { PageServerLoad } from './$types';
import { getTomorrowPlannerData } from '#lib/server/services/tomorrow.service.js';

export const load: PageServerLoad = async ({ locals }) => {
	const tomorrow = await getTomorrowPlannerData(locals.user!);
	return { tomorrow };
};
