CREATE TYPE "public"."timer_mode" AS ENUM('stopwatch', 'countdown');--> statement-breakpoint
CREATE TYPE "public"."timer_target_type" AS ENUM('ACTIVITY', 'PLAN_ITEM', 'ROUTINE');--> statement-breakpoint
CREATE TABLE "active_timers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"target_type" timer_target_type NOT NULL,
	"activity_id" uuid,
	"plan_item_id" uuid,
	"todo_id" uuid,
	"routine_id" uuid,
	"mode" timer_mode DEFAULT 'stopwatch' NOT NULL,
	"target_seconds" integer,
	"accumulated_seconds" integer DEFAULT 0 NOT NULL,
	"segment_started_at" timestamp with time zone,
	"active_session_id" uuid,
	"checked_item_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "active_timers_target_positive_chk" CHECK ("active_timers"."target_seconds" IS NULL OR "active_timers"."target_seconds" > 0),
	CONSTRAINT "active_timers_accum_nonneg_chk" CHECK ("active_timers"."accumulated_seconds" >= 0),
	CONSTRAINT "active_timers_target_ref_chk" CHECK (("active_timers"."target_type" = 'ACTIVITY' AND "active_timers"."activity_id" IS NOT NULL) OR ("active_timers"."target_type" = 'PLAN_ITEM' AND "active_timers"."plan_item_id" IS NOT NULL) OR ("active_timers"."target_type" = 'ROUTINE' AND "active_timers"."routine_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_plan_item_id_daily_plan_items_id_fk" FOREIGN KEY ("plan_item_id") REFERENCES "public"."daily_plan_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_todo_id_activity_todos_id_fk" FOREIGN KEY ("todo_id") REFERENCES "public"."activity_todos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_timers" ADD CONSTRAINT "active_timers_active_session_id_activity_sessions_id_fk" FOREIGN KEY ("active_session_id") REFERENCES "public"."activity_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "active_timers" ("user_id", "target_type", "activity_id", "plan_item_id", "todo_id", "mode", "target_seconds", "accumulated_seconds", "segment_started_at", "active_session_id", "created_at", "updated_at")
SELECT
	s."user_id",
	(CASE WHEN s."plan_item_id" IS NOT NULL THEN 'PLAN_ITEM' ELSE 'ACTIVITY' END)::timer_target_type,
	s."activity_id",
	s."plan_item_id",
	s."todo_id",
	(CASE WHEN s."pomodoro_duration_minutes" IS NOT NULL AND s."pomodoro_duration_minutes" > 0 THEN 'countdown' ELSE 'stopwatch' END)::timer_mode,
	CASE WHEN s."pomodoro_duration_minutes" IS NOT NULL AND s."pomodoro_duration_minutes" > 0 THEN s."pomodoro_duration_minutes" * 60 ELSE NULL END,
	0,
	s."start_at",
	s."id",
	s."created_at",
	now()
FROM "activity_sessions" s
WHERE s."end_at" IS NULL AND (s."activity_id" IS NOT NULL OR s."plan_item_id" IS NOT NULL);--> statement-breakpoint
INSERT INTO "active_timers" ("user_id", "target_type", "routine_id", "mode", "target_seconds", "accumulated_seconds", "segment_started_at", "checked_item_ids", "created_at", "updated_at")
SELECT
	rt."user_id",
	'ROUTINE'::timer_target_type,
	rt."routine_id",
	rt."mode"::text::timer_mode,
	rt."target_seconds",
	rt."accumulated_seconds",
	rt."segment_started_at",
	rt."checked_item_ids",
	rt."created_at",
	rt."updated_at"
FROM "active_routine_timers" rt;--> statement-breakpoint
ALTER TABLE "active_routine_timers" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "active_routine_timers" CASCADE;--> statement-breakpoint
DROP INDEX "activity_sessions_active_activity_uidx";--> statement-breakpoint
CREATE UNIQUE INDEX "active_timers_activity_uidx" ON "active_timers" USING btree ("activity_id") WHERE "active_timers"."activity_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "active_timers_plan_item_uidx" ON "active_timers" USING btree ("plan_item_id") WHERE "active_timers"."plan_item_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "active_timers_routine_uidx" ON "active_timers" USING btree ("routine_id") WHERE "active_timers"."routine_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "active_timers_user_idx" ON "active_timers" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "activity_sessions_active_activity_uidx" ON "activity_sessions" USING btree ("activity_id") WHERE "activity_sessions"."end_at" IS NULL AND "activity_sessions"."activity_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_sessions" DROP COLUMN "pomodoro_duration_minutes";--> statement-breakpoint
ALTER TABLE "activity_sessions" DROP COLUMN "pomodoro_end_at";--> statement-breakpoint
DROP TYPE "public"."routine_timer_mode";