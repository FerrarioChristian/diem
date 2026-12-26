import { relations, sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	pgEnum,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

// --- Enums ---

export const goalPeriodEnum = pgEnum('goal_period', ['WEEKLY', 'MONTHLY']);
export const goalTypeEnum = pgEnum('goal_type', ['TARGET', 'LIMIT']);
export const recurrenceTypeEnum = pgEnum('recurrence_type', [
	'DAYS_INTERVAL',
	'WEEKLY_DAYS',
	'MONTHLY_DATE'
]);
export const dailyPlanTypeEnum = pgEnum('daily_plan_type', ['WORK_TARGET', 'EVENT', 'PERSONAL']);
export const focusLevelEnum = pgEnum('focus_level', ['LOW', 'MEDIUM', 'HIGH']);
export const timeSlotEnum = pgEnum('time_slot', ['MORNING', 'AFTERNOON', 'EVENING', 'FLEXIBLE']);
export const todoStatusEnum = pgEnum('todo_status', ['OPEN', 'IN_PROGRESS', 'DONE']);
export const todoPriorityEnum = pgEnum('todo_priority', ['LOW', 'NORMAL', 'HIGH']);
export const timerModeEnum = pgEnum('timer_mode', ['stopwatch', 'countdown']);
export const timerTargetTypeEnum = pgEnum('timer_target_type', [
	'ACTIVITY',
	'PLAN_ITEM',
	'ROUTINE'
]);

// --- Tables ---

export const users = pgTable(
	'users',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		username: text('username').notNull().unique(),
		passwordHash: text('password_hash').notNull(),
		timezone: text('timezone').notNull().default('Europe/Rome'),
		wakeTime: text('wake_time').notNull().default('08:00'),
		bedTime: text('bed_time').notNull().default('23:30'),
		sleepTargetMinutes: integer('sleep_target_minutes').notNull().default(480),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check(
			'users_sleep_target_range_chk',
			sql`${t.sleepTargetMinutes} >= 180 AND ${t.sleepTargetMinutes} <= 960`
		)
	]
);

export const authSessions = pgTable(
	'auth_sessions',
	{
		id: text('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('auth_sessions_user_id_idx').on(t.userId),
		index('auth_sessions_expires_at_idx').on(t.expiresAt)
	]
);

export const apiTokens = pgTable(
	'api_tokens',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		tokenPrefix: text('token_prefix').notNull(),
		tokenHash: text('token_hash').notNull().unique(),
		scopes: text('scopes').array().notNull(),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('api_tokens_user_id_idx').on(t.userId)]
);

export const userAiSettings = pgTable('user_ai_settings', {
	userId: uuid('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	llmUseCustom: boolean('llm_use_custom').notNull().default(false),
	llmBaseUrl: text('llm_base_url'),
	llmModel: text('llm_model'),
	llmApiKeyEnc: text('llm_api_key_enc'),
	llmEnableThinking: boolean('llm_enable_thinking').notNull().default(false),
	mcpUseCustomUrl: boolean('mcp_use_custom_url').notNull().default(false),
	mcpUrl: text('mcp_url'),
	mcpTokenEnc: text('mcp_token_enc'),
	mcpTokenPrefix: text('mcp_token_prefix'),
	decisionUseCustom: boolean('decision_use_custom').notNull().default(false),
	decisionModel: text('decision_model'),
	decisionApiKeyEnc: text('decision_api_key_enc'),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const categories = pgTable(
	'categories',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		color: text('color').notNull().default('blue'),
		icon: text('icon').notNull().default('folder'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('categories_user_name_uidx').on(t.userId, t.name)]
);

export const tags = pgTable(
	'tags',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		color: text('color').notNull().default('slate'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('tags_user_name_uidx').on(t.userId, t.name)]
);

export const activities = pgTable(
	'activities',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
		description: text('description'),
		focusLevel: focusLevelEnum('focus_level').notNull().default('HIGH'),
		defaultEstimatedMinutes: integer('default_estimated_minutes'),
		isFavorite: boolean('is_favorite').notNull().default(false),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check(
			'activities_default_est_positive_chk',
			sql`${t.defaultEstimatedMinutes} IS NULL OR ${t.defaultEstimatedMinutes} > 0`
		),
		index('activities_user_archived_idx').on(t.userId, t.archivedAt),
		index('activities_category_id_idx').on(t.categoryId)
	]
);

export const activityTodos = pgTable(
	'activity_todos',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		activityId: uuid('activity_id')
			.notNull()
			.references(() => activities.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		notes: text('notes'),
		status: todoStatusEnum('status').notNull().default('OPEN'),
		priority: todoPriorityEnum('priority').notNull().default('NORMAL'),
		estimatedMinutes: integer('estimated_minutes'),
		plannedDate: date('planned_date', { mode: 'string' }),
		dueDate: date('due_date', { mode: 'string' }),
		timeSlot: timeSlotEnum('time_slot').notNull().default('FLEXIBLE'),
		preferredTime: text('preferred_time'),
		allowOverlap: boolean('allow_overlap').notNull().default(false),
		focusLevelOverride: focusLevelEnum('focus_level_override'),
		sortOrder: integer('sort_order').notNull().default(0),
		completedAt: timestamp('completed_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check(
			'activity_todos_estimated_positive_chk',
			sql`${t.estimatedMinutes} IS NULL OR ${t.estimatedMinutes} > 0`
		),
		index('activity_todos_user_planned_idx').on(t.userId, t.plannedDate),
		index('activity_todos_user_due_idx').on(t.userId, t.dueDate),
		index('activity_todos_user_status_idx').on(t.userId, t.status),
		index('activity_todos_user_completed_at_idx').on(t.userId, t.completedAt),
		index('activity_todos_activity_status_idx').on(t.activityId, t.status, t.sortOrder)
	]
);

export const activityTodoChecklistItems = pgTable(
	'activity_todo_checklist_items',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		todoId: uuid('todo_id')
			.notNull()
			.references(() => activityTodos.id, { onDelete: 'cascade' }),
		label: text('label').notNull(),
		completed: boolean('completed').notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(t) => [index('activity_todo_checklist_todo_order_idx').on(t.todoId, t.sortOrder)]
);

export const activitySessions = pgTable(
	'activity_sessions',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'cascade' }),
		planItemId: uuid('plan_item_id').references(() => dailyPlanItems.id, { onDelete: 'set null' }),
		todoId: uuid('todo_id').references(() => activityTodos.id, { onDelete: 'set null' }),
		startAt: timestamp('start_at', { withTimezone: true }).notNull(),
		endAt: timestamp('end_at', { withTimezone: true }),
		focusQuality: smallint('focus_quality'),
		notes: text('notes'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('activity_sessions_active_activity_uidx')
			.on(t.activityId)
			.where(sql`${t.endAt} IS NULL AND ${t.activityId} IS NOT NULL`),
		uniqueIndex('activity_sessions_active_plan_item_uidx')
			.on(t.planItemId)
			.where(sql`${t.endAt} IS NULL AND ${t.planItemId} IS NOT NULL`),
		check(
			'activity_sessions_valid_range_chk',
			sql`${t.endAt} IS NULL OR ${t.endAt} >= ${t.startAt}`
		),
		check(
			'activity_sessions_focus_quality_chk',
			sql`${t.focusQuality} IS NULL OR (${t.focusQuality} >= 1 AND ${t.focusQuality} <= 3)`
		),
		index('activity_sessions_user_active_idx')
			.on(t.userId)
			.where(sql`${t.endAt} IS NULL`),
		index('activity_sessions_user_start_idx').on(t.userId, t.startAt),
		index('activity_sessions_user_end_idx').on(t.userId, t.endAt),
		index('activity_sessions_activity_start_idx').on(t.activityId, t.startAt),
		index('activity_sessions_todo_id_idx').on(t.todoId),
		index('activity_sessions_plan_item_id_idx').on(t.planItemId)
	]
);

export const goals = pgTable(
	'goals',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'cascade' }),
		activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'cascade' }),
		period: goalPeriodEnum('period').notNull(),
		goalType: goalTypeEnum('goal_type').notNull().default('TARGET'),
		targetMinutes: integer('target_minutes').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check('goals_target_positive_chk', sql`${t.targetMinutes} > 0`),
		check(
			'goals_single_scope_chk',
			sql`NOT (${t.categoryId} IS NOT NULL AND ${t.activityId} IS NOT NULL)`
		),
		index('goals_user_id_idx').on(t.userId),
		index('goals_category_id_idx').on(t.categoryId),
		index('goals_activity_id_idx').on(t.activityId)
	]
);

export const routineGroups = pgTable(
	'routine_groups',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
		description: text('description'),
		defaultTimeSlot: timeSlotEnum('default_time_slot').notNull().default('FLEXIBLE'),
		preferredTime: text('preferred_time'),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('routine_groups_user_name_uidx').on(t.userId, t.name),
		index('routine_groups_user_order_idx').on(t.userId, t.sortOrder),
		index('routine_groups_category_id_idx').on(t.categoryId)
	]
);

export const routines = pgTable(
	'routines',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
		activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
		description: text('description'),
		focusLevel: focusLevelEnum('focus_level').notNull().default('LOW'),
		timeSlot: timeSlotEnum('time_slot').notNull().default('FLEXIBLE'),
		preferredTime: text('preferred_time'),
		allowOverlap: boolean('allow_overlap').notNull().default(false),
		estimatedMinutes: integer('estimated_minutes').notNull().default(5),
		recurrenceType: recurrenceTypeEnum('recurrence_type').notNull().default('DAYS_INTERVAL'),
		frequencyDays: integer('frequency_days'),
		targetDaysOfWeek: smallint('target_days_of_week').array(),
		targetDayOfMonth: smallint('target_day_of_month'),
		lastCompletedAt: timestamp('last_completed_at', { withTimezone: true }),
		lastCompletedDate: date('last_completed_date', { mode: 'string' }),
		postponedUntil: date('postponed_until', { mode: 'string' }),
		skippedUntil: date('skipped_until', { mode: 'string' }),
		pulledToDate: date('pulled_to_date', { mode: 'string' }),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check('routines_estimated_positive_chk', sql`${t.estimatedMinutes} > 0`),
		check(
			'routines_frequency_positive_chk',
			sql`${t.frequencyDays} IS NULL OR ${t.frequencyDays} > 0`
		),
		check(
			'routines_target_day_of_month_chk',
			sql`${t.targetDayOfMonth} IS NULL OR (${t.targetDayOfMonth} >= 1 AND ${t.targetDayOfMonth} <= 31)`
		),
		check(
			'routines_recurrence_consistency_chk',
			sql`(${t.recurrenceType}::text = 'DAYS_INTERVAL' AND ${t.frequencyDays} IS NOT NULL) OR (${t.recurrenceType}::text = 'WEEKLY_DAYS' AND ${t.targetDaysOfWeek} IS NOT NULL AND cardinality(${t.targetDaysOfWeek}) > 0) OR (${t.recurrenceType}::text = 'MONTHLY_DATE' AND ${t.targetDayOfMonth} IS NOT NULL AND ${t.targetDayOfMonth} >= 1 AND ${t.targetDayOfMonth} <= 31)`
		),
		index('routines_user_archived_idx').on(t.userId, t.archivedAt),
		index('routines_category_id_idx').on(t.categoryId),
		index('routines_activity_id_idx').on(t.activityId)
	]
);

export const routineGroupMemberships = pgTable(
	'routine_group_memberships',
	{
		routineId: uuid('routine_id')
			.notNull()
			.references(() => routines.id, { onDelete: 'cascade' }),
		groupId: uuid('group_id')
			.notNull()
			.references(() => routineGroups.id, { onDelete: 'cascade' }),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(t) => [
		primaryKey({ columns: [t.routineId, t.groupId] }),
		index('routine_group_memberships_group_idx').on(t.groupId, t.sortOrder)
	]
);

export const activityTags = pgTable(
	'activity_tags',
	{
		activityId: uuid('activity_id')
			.notNull()
			.references(() => activities.id, { onDelete: 'cascade' }),
		tagId: uuid('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(t) => [
		primaryKey({ columns: [t.activityId, t.tagId] }),
		index('activity_tags_tag_idx').on(t.tagId)
	]
);

export const routineTags = pgTable(
	'routine_tags',
	{
		routineId: uuid('routine_id')
			.notNull()
			.references(() => routines.id, { onDelete: 'cascade' }),
		tagId: uuid('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(t) => [
		primaryKey({ columns: [t.routineId, t.tagId] }),
		index('routine_tags_tag_idx').on(t.tagId)
	]
);

export const routineChecklistItems = pgTable(
	'routine_checklist_items',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		routineId: uuid('routine_id')
			.notNull()
			.references(() => routines.id, { onDelete: 'cascade' }),
		label: text('label').notNull(),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(t) => [index('routine_checklist_routine_order_idx').on(t.routineId, t.sortOrder)]
);

export const routineCompletions = pgTable(
	'routine_completions',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		routineId: uuid('routine_id')
			.notNull()
			.references(() => routines.id, { onDelete: 'cascade' }),
		completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
		completedDate: date('completed_date', { mode: 'string' }).notNull(),
		actualDurationSeconds: integer('actual_duration_seconds'),
		onTime: boolean('on_time').notNull().default(true),
		notes: text('notes'),
		linkedActivitySessionId: uuid('linked_activity_session_id').references(
			() => activitySessions.id,
			{ onDelete: 'set null' }
		)
	},
	(t) => [
		check(
			'routine_completions_duration_nonneg_chk',
			sql`${t.actualDurationSeconds} IS NULL OR ${t.actualDurationSeconds} >= 0`
		),
		index('routine_completions_user_date_idx').on(t.userId, t.completedDate),
		index('routine_completions_user_completed_at_idx').on(t.userId, t.completedAt),
		index('routine_completions_routine_completed_idx').on(t.routineId, t.completedAt),
		index('routine_completions_linked_session_idx').on(t.linkedActivitySessionId)
	]
);

export const dailyPlanItems = pgTable(
	'daily_plan_items',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
		categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
		date: date('date', { mode: 'string' }).notNull(),
		title: text('title').notNull(),
		itemType: dailyPlanTypeEnum('item_type').notNull().default('EVENT'),
		plannedMinutes: integer('planned_minutes'),
		startTime: text('start_time'),
		allowOverlap: boolean('allow_overlap').notNull().default(false),
		completed: boolean('completed').notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0),
		notes: text('notes'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check(
			'daily_plan_items_planned_positive_chk',
			sql`${t.plannedMinutes} IS NULL OR ${t.plannedMinutes} > 0`
		),
		index('daily_plan_items_user_date_order_idx').on(t.userId, t.date, t.sortOrder),
		index('daily_plan_items_activity_id_idx').on(t.activityId),
		index('daily_plan_items_category_id_idx').on(t.categoryId)
	]
);

export const activeTimers = pgTable(
	'active_timers',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		targetType: timerTargetTypeEnum('target_type').notNull(),
		activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'cascade' }),
		planItemId: uuid('plan_item_id').references(() => dailyPlanItems.id, { onDelete: 'cascade' }),
		todoId: uuid('todo_id').references(() => activityTodos.id, { onDelete: 'set null' }),
		routineId: uuid('routine_id').references(() => routines.id, { onDelete: 'cascade' }),
		mode: timerModeEnum('mode').notNull().default('stopwatch'),
		targetSeconds: integer('target_seconds'),
		accumulatedSeconds: integer('accumulated_seconds').notNull().default(0),
		segmentStartedAt: timestamp('segment_started_at', { withTimezone: true }),
		activeSessionId: uuid('active_session_id').references(() => activitySessions.id, {
			onDelete: 'set null'
		}),
		checkedItemIds: text('checked_item_ids')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('active_timers_activity_uidx')
			.on(t.activityId)
			.where(sql`${t.activityId} IS NOT NULL`),
		uniqueIndex('active_timers_plan_item_uidx')
			.on(t.planItemId)
			.where(sql`${t.planItemId} IS NOT NULL`),
		uniqueIndex('active_timers_routine_uidx')
			.on(t.routineId)
			.where(sql`${t.routineId} IS NOT NULL`),
		index('active_timers_user_idx').on(t.userId, t.createdAt),
		check(
			'active_timers_target_positive_chk',
			sql`${t.targetSeconds} IS NULL OR ${t.targetSeconds} > 0`
		),
		check('active_timers_accum_nonneg_chk', sql`${t.accumulatedSeconds} >= 0`),
		check(
			'active_timers_target_ref_chk',
			sql`(${t.targetType} = 'ACTIVITY' AND ${t.activityId} IS NOT NULL) OR (${t.targetType} = 'PLAN_ITEM' AND ${t.planItemId} IS NOT NULL) OR (${t.targetType} = 'ROUTINE' AND ${t.routineId} IS NOT NULL)`
		)
	]
);

export const sleepLogs = pgTable(
	'sleep_logs',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		bedAt: timestamp('bed_at', { withTimezone: true }),
		wakeAt: timestamp('wake_at', { withTimezone: true }),
		durationMinutes: integer('duration_minutes').notNull(),
		quality: smallint('quality'),
		notes: text('notes'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('sleep_logs_user_date_uidx').on(t.userId, t.date),
		check(
			'sleep_logs_duration_range_chk',
			sql`${t.durationMinutes} > 0 AND ${t.durationMinutes} <= 1440`
		),
		check(
			'sleep_logs_quality_range_chk',
			sql`${t.quality} IS NULL OR (${t.quality} >= 1 AND ${t.quality} <= 5)`
		)
	]
);

// --- Drizzle Relations ---

export const usersRelations = relations(users, ({ one, many }) => ({
	aiSettings: one(userAiSettings),
	authSessions: many(authSessions),
	apiTokens: many(apiTokens),
	categories: many(categories),
	tags: many(tags),
	activities: many(activities),
	activityTodos: many(activityTodos),
	activitySessions: many(activitySessions),
	goals: many(goals),
	routineGroups: many(routineGroups),
	routines: many(routines),
	routineCompletions: many(routineCompletions),
	activeTimers: many(activeTimers),
	dailyPlanItems: many(dailyPlanItems),
	sleepLogs: many(sleepLogs)
}));

export const authSessionsRelations = relations(authSessions, ({ one }) => ({
	user: one(users, { fields: [authSessions.userId], references: [users.id] })
}));

export const apiTokensRelations = relations(apiTokens, ({ one }) => ({
	user: one(users, { fields: [apiTokens.userId], references: [users.id] })
}));

export const userAiSettingsRelations = relations(userAiSettings, ({ one }) => ({
	user: one(users, { fields: [userAiSettings.userId], references: [users.id] })
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
	user: one(users, { fields: [categories.userId], references: [users.id] }),
	activities: many(activities),
	routineGroups: many(routineGroups),
	routines: many(routines),
	goals: many(goals)
}));

export const activitiesRelations = relations(activities, ({ one, many }) => ({
	user: one(users, { fields: [activities.userId], references: [users.id] }),
	category: one(categories, { fields: [activities.categoryId], references: [categories.id] }),
	todos: many(activityTodos),
	sessions: many(activitySessions),
	goals: many(goals),
	routines: many(routines),
	dailyPlanItems: many(dailyPlanItems)
}));

export const activityTodosRelations = relations(activityTodos, ({ one, many }) => ({
	user: one(users, { fields: [activityTodos.userId], references: [users.id] }),
	activity: one(activities, { fields: [activityTodos.activityId], references: [activities.id] }),
	sessions: many(activitySessions)
}));

export const activitySessionsRelations = relations(activitySessions, ({ one }) => ({
	user: one(users, { fields: [activitySessions.userId], references: [users.id] }),
	activity: one(activities, { fields: [activitySessions.activityId], references: [activities.id] }),
	todo: one(activityTodos, { fields: [activitySessions.todoId], references: [activityTodos.id] })
}));

export const goalsRelations = relations(goals, ({ one }) => ({
	user: one(users, { fields: [goals.userId], references: [users.id] }),
	category: one(categories, { fields: [goals.categoryId], references: [categories.id] }),
	activity: one(activities, { fields: [goals.activityId], references: [activities.id] })
}));

export const routineGroupsRelations = relations(routineGroups, ({ one, many }) => ({
	user: one(users, { fields: [routineGroups.userId], references: [users.id] }),
	category: one(categories, { fields: [routineGroups.categoryId], references: [categories.id] }),
	memberships: many(routineGroupMemberships)
}));

export const routinesRelations = relations(routines, ({ one, many }) => ({
	user: one(users, { fields: [routines.userId], references: [users.id] }),
	category: one(categories, { fields: [routines.categoryId], references: [categories.id] }),
	activity: one(activities, { fields: [routines.activityId], references: [activities.id] }),
	memberships: many(routineGroupMemberships),
	checklistItems: many(routineChecklistItems),
	completions: many(routineCompletions),
	activeTimers: many(activeTimers)
}));

export const routineGroupMembershipsRelations = relations(routineGroupMemberships, ({ one }) => ({
	routine: one(routines, {
		fields: [routineGroupMemberships.routineId],
		references: [routines.id]
	}),
	group: one(routineGroups, {
		fields: [routineGroupMemberships.groupId],
		references: [routineGroups.id]
	})
}));

export const routineChecklistItemsRelations = relations(routineChecklistItems, ({ one }) => ({
	routine: one(routines, {
		fields: [routineChecklistItems.routineId],
		references: [routines.id]
	})
}));

export const routineCompletionsRelations = relations(routineCompletions, ({ one }) => ({
	user: one(users, { fields: [routineCompletions.userId], references: [users.id] }),
	routine: one(routines, {
		fields: [routineCompletions.routineId],
		references: [routines.id]
	}),
	linkedActivitySession: one(activitySessions, {
		fields: [routineCompletions.linkedActivitySessionId],
		references: [activitySessions.id]
	})
}));

export const activeTimersRelations = relations(activeTimers, ({ one }) => ({
	user: one(users, { fields: [activeTimers.userId], references: [users.id] }),
	activity: one(activities, { fields: [activeTimers.activityId], references: [activities.id] }),
	planItem: one(dailyPlanItems, {
		fields: [activeTimers.planItemId],
		references: [dailyPlanItems.id]
	}),
	todo: one(activityTodos, { fields: [activeTimers.todoId], references: [activityTodos.id] }),
	routine: one(routines, { fields: [activeTimers.routineId], references: [routines.id] }),
	activeSession: one(activitySessions, {
		fields: [activeTimers.activeSessionId],
		references: [activitySessions.id]
	})
}));

export const dailyPlanItemsRelations = relations(dailyPlanItems, ({ one }) => ({
	user: one(users, { fields: [dailyPlanItems.userId], references: [users.id] }),
	activity: one(activities, {
		fields: [dailyPlanItems.activityId],
		references: [activities.id]
	})
}));

export const sleepLogsRelations = relations(sleepLogs, ({ one }) => ({
	user: one(users, { fields: [sleepLogs.userId], references: [users.id] })
}));

export const tagsRelations = relations(tags, ({ one, many }) => ({
	user: one(users, { fields: [tags.userId], references: [users.id] }),
	activityTags: many(activityTags),
	routineTags: many(routineTags)
}));

export const activityTagsRelations = relations(activityTags, ({ one }) => ({
	activity: one(activities, { fields: [activityTags.activityId], references: [activities.id] }),
	tag: one(tags, { fields: [activityTags.tagId], references: [tags.id] })
}));

export const routineTagsRelations = relations(routineTags, ({ one }) => ({
	routine: one(routines, { fields: [routineTags.routineId], references: [routines.id] }),
	tag: one(tags, { fields: [routineTags.tagId], references: [tags.id] })
}));

// --- Inferred Types ---

export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type AuthSession = typeof authSessions.$inferSelect;
export type ApiToken = typeof apiTokens.$inferSelect;
export type NewApiToken = typeof apiTokens.$inferInsert;
export type UserAiSettings = typeof userAiSettings.$inferSelect;
export type NewUserAiSettings = typeof userAiSettings.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
export type ActivityTodo = typeof activityTodos.$inferSelect;
export type NewActivityTodo = typeof activityTodos.$inferInsert;
export type ActivitySession = typeof activitySessions.$inferSelect;
export type NewActivitySession = typeof activitySessions.$inferInsert;
export type Goal = typeof goals.$inferSelect;
export type NewGoal = typeof goals.$inferInsert;
export type GoalPeriod = (typeof goalPeriodEnum.enumValues)[number];
export type GoalType = (typeof goalTypeEnum.enumValues)[number];
export type FocusLevel = (typeof focusLevelEnum.enumValues)[number];
export type TimeSlot = (typeof timeSlotEnum.enumValues)[number];
export type TodoStatus = (typeof todoStatusEnum.enumValues)[number];
export type TodoPriority = (typeof todoPriorityEnum.enumValues)[number];
export type ActivityTodoChecklistItem = typeof activityTodoChecklistItems.$inferSelect;
export type RoutineGroup = typeof routineGroups.$inferSelect;
export type NewRoutineGroup = typeof routineGroups.$inferInsert;
export type Routine = typeof routines.$inferSelect;
export type NewRoutine = typeof routines.$inferInsert;
export type RecurrenceType = (typeof recurrenceTypeEnum.enumValues)[number];
export type RoutineChecklistItem = typeof routineChecklistItems.$inferSelect;
export type RoutineCompletion = typeof routineCompletions.$inferSelect;
export type TimerMode = (typeof timerModeEnum.enumValues)[number];
export type TimerTargetType = (typeof timerTargetTypeEnum.enumValues)[number];
export type RoutineTimerMode = TimerMode;
export type ActiveTimerRow = typeof activeTimers.$inferSelect;
export type NewActiveTimerRow = typeof activeTimers.$inferInsert;
export type DailyPlanItem = typeof dailyPlanItems.$inferSelect;
export type NewDailyPlanItem = typeof dailyPlanItems.$inferInsert;
export type DailyPlanType = (typeof dailyPlanTypeEnum.enumValues)[number];
export type SleepLog = typeof sleepLogs.$inferSelect;
export type NewSleepLog = typeof sleepLogs.$inferInsert;
