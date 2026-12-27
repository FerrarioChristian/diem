import type { FocusLevel, RecurrenceType, TimeSlot } from '#lib/server/db/schema.js';
import type { DurationCalibration } from '#lib/domain/calibration.js';
import type { RoutineStatus } from '#lib/domain/recurrence.js';
import type { HeatmapCompletionInput, HeatmapResult } from '#lib/domain/heatmap.js';
import type { RoutineGroupView } from './routine-group.service.js';
import type { TagRef } from './tag.service.js';

export interface RoutineGroupRef {
	id: string;
	name: string;
	categoryId: string | null;
	defaultTimeSlot: TimeSlot;
	preferredTime: string | null;
}

export interface RoutineView {
	id: string;
	name: string;
	description: string | null;
	groups: RoutineGroupRef[];
	groupIds: string[];
	sessionGroup: string;
	explicitCategoryId: string | null;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	focusLevel: FocusLevel;
	timeSlot: TimeSlot;
	preferredTime: string | null;
	allowOverlap: boolean;
	estimatedMinutes: number;
	recurrenceType: RecurrenceType;
	frequencyDays: number | null;
	targetDaysOfWeek: number[] | null;
	targetDayOfMonth: number | null;
	recurrenceLabel: string;
	activityId: string | null;
	activityName: string | null;
	lastCompletedAt: string | null;
	lastCompletedDate: string | null;
	postponedUntil: string | null;
	skippedUntil: string | null;
	pulledToDate: string | null;
	archivedAt: string | null;
	checklistItems: Array<{ id: string; label: string; sortOrder: number }>;
	tags: TagRef[];
	status: RoutineStatus;
	nextDueDate: string;
	daysOverdue: number;
	daysUntilDue: number;
	isDueOrOverdue: boolean;
	isPulledEarly: boolean;
}

export interface RoutineSessionSummary {
	groupId: string;
	sessionGroup: string;
	categoryId: string | null;
	categoryName: string | null;
	categoryColor: string;
	categoryIcon: string;
	defaultTimeSlot: TimeSlot;
	preferredTime: string | null;
	totalTasks: number;
	dueTasks: number;
	totalEstimatedMinutesDue: number;
	dueRoutines: RoutineView[];
	upcomingSoonRoutines: RoutineView[];
}

export interface RoutineStatsView {
	totalRoutines: number;
	dueTodayCount: number;
	overdueCount: number;
	completedTodayCount: number;
	totalEstimatedMinutesDue: number;
	completedThisWeekCount: number;
	completedThisMonthCount: number;
	totalActualSecondsThisWeek: number;
	onTimeRatePercent: number;
	averageDurationMinutes: number | null;
	completionsPerGroupWeek: Array<{ group: string; count: number }>;
}

export interface RoutinesPageData {
	routines: RoutineView[];
	archivedRoutines: RoutineView[];
	dueRoutines: RoutineView[];
	standaloneDueRoutines: RoutineView[];
	standaloneUpcomingSoonRoutines: RoutineView[];
	postponedRoutines: RoutineView[];
	groups: RoutineGroupView[];
	categories: Array<{ id: string; name: string; color: string }>;
	tags: TagRef[];
	sessionSummaries: RoutineSessionSummary[];
	existingGroups: string[];
	stats: RoutineStatsView;
	heatmapRawCompletions: HeatmapCompletionInput[];
	initialHeatmap: HeatmapResult;
	todayStr: string;
}

export function resolveRoutineCategoryId(params: {
	routineCategoryId: string | null;
	groups: Array<{ categoryId: string | null }>;
	activityCategoryId: string | null;
}): string | null {
	if (params.routineCategoryId) return params.routineCategoryId;
	const groupCat = params.groups.find((g) => g.categoryId !== null)?.categoryId;
	if (groupCat) return groupCat;
	return params.activityCategoryId ?? null;
}

export interface RoutineUpsertInput {
	name: string;
	description?: string | null;
	groupIds?: string[] | null;
	newGroupName?: string | null;
	categoryId?: string | null;
	focusLevel?: FocusLevel;
	timeSlot?: TimeSlot;
	preferredTime?: string | null;
	estimatedMinutes: number;
	recurrenceType: RecurrenceType;
	frequencyDays?: number | null;
	targetDaysOfWeek?: number[] | null;
	targetDayOfMonth?: number | null;
	activityId?: string | null;
	checklistItems: string[];
	tagNames?: string[];
}

export interface RoutineCompletionDetailRow {
	id: string;
	completedAt: string;
	completedDate: string;
	actualDurationSeconds: number | null;
	onTime: boolean;
	notes: string | null;
	linkedActivitySessionId: string | null;
}

export interface RoutineCompletionsPage {
	completions: RoutineCompletionDetailRow[];
	totalCount: number;
	hasMore: boolean;
}

export interface RoutineDetailView {
	routine: RoutineView;
	completions: RoutineCompletionDetailRow[];
	hasMoreCompletions: boolean;
	heatmapCompletions: HeatmapCompletionInput[];
	stats: {
		totalCompletions: number;
		onTimeRatePercent: number;
		averageDurationMinutes: number | null;
		calibration: DurationCalibration | null;
		currentStreak: number;
		longestStreak: number;
		lastCompletedDaysAgo: number | null;
	};
	todayStr: string;
}
