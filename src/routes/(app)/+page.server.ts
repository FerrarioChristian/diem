import type { PageServerLoad } from './$types';
import { getTodayCommandCenter } from '#lib/server/services/today.service.js';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const parentPromise = parent();
	const today = await getTodayCommandCenter(locals.user!, {
		activeSessionsPromise: parentPromise.then((p) => p.activeSessions),
		activitiesPromise: parentPromise.then((p) => p.quickJumpActivities)
	});
	return { today };
};
