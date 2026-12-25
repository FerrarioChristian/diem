import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { parseJsonBody, requireApiUser } from '#lib/server/http/api.js';
import { createPlanItem } from '#lib/server/services/calendar.service.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const body = await parseJsonBody(request, dailyPlanItemSchema);
	if (!body.ok) return body.response;

	const resolvedMinutes =
		body.data.plannedMinutes && body.data.plannedMinutes > 0
			? body.data.plannedMinutes
			: body.data.plannedHours && body.data.plannedHours > 0
				? Math.round(body.data.plannedHours * 60)
				: null;

	const plannedMinutes =
		body.data.itemType === 'WORK_TARGET' ? (resolvedMinutes ?? 60) : resolvedMinutes;

	const created = await createPlanItem(auth.data.id, {
		date: body.data.date,
		title: body.data.title,
		itemType: body.data.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT',
		plannedMinutes,
		activityId: body.data.itemType === 'WORK_TARGET' ? (body.data.activityId ?? null) : null,
		categoryId: body.data.itemType === 'EVENT' ? (body.data.categoryId ?? null) : null,
		startTime: body.data.startTime || null,
		notes: body.data.notes ?? null
	});

	return json({ ok: true, id: created.id }, { status: 201 });
};
