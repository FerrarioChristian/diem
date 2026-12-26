import type { PageServerLoad } from './$types';
import { getTomorrowPlannerData } from '#lib/server/services/tomorrow.service.js';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const tomorrow = await getTomorrowPlannerData(locals.user!, {
		activitiesPromise: parent().then((p) => p.quickJumpActivities)
	});
	return { tomorrow };
};
