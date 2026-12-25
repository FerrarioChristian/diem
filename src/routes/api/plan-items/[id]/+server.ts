import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dailyPlanItemSchema } from '#lib/schemas/calendar.js';
import { parseJsonBody, requireApiUser, requireUuidParam } from '#lib/server/http/api.js';
import { deletePlanItem, updatePlanItem } from '#lib/server/services/calendar.service.js';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'plan item id');
	if (!id.ok) return id.response;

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

	const res = await updatePlanItem(auth.data.id, id.data, {
		date: body.data.date,
		title: body.data.title,
		itemType: body.data.itemType === 'WORK_TARGET' ? 'WORK_TARGET' : 'EVENT',
		plannedMinutes,
		activityId: body.data.itemType === 'WORK_TARGET' ? (body.data.activityId ?? null) : null,
		categoryId: body.data.itemType === 'EVENT' ? (body.data.categoryId ?? null) : null,
		startTime: body.data.startTime || null,
		notes: body.data.notes ?? null
	});

	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	const auth = requireApiUser(locals);
	if (!auth.ok) return auth.response;

	const id = requireUuidParam(params.id, 'plan item id');
	if (!id.ok) return id.response;

	const res = await deletePlanItem(auth.data.id, id.data);
	if (!res.ok) {
		return json({ error: 'Plan item not found' }, { status: 404 });
	}

	return json({ ok: true });
};
