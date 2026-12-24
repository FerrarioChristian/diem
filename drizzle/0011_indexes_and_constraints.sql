DROP INDEX "categories_user_id_idx";--> statement-breakpoint
DROP INDEX "sleep_logs_user_date_idx";--> statement-breakpoint
DROP INDEX "tags_user_id_idx";--> statement-breakpoint
CREATE INDEX "activity_sessions_user_active_idx" ON "activity_sessions" USING btree ("user_id") WHERE "activity_sessions"."end_at" IS NULL;--> statement-breakpoint
CREATE INDEX "activity_sessions_user_end_idx" ON "activity_sessions" USING btree ("user_id","end_at");--> statement-breakpoint
CREATE INDEX "activity_todos_user_status_idx" ON "activity_todos" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "activity_todos_user_completed_at_idx" ON "activity_todos" USING btree ("user_id","completed_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "daily_plan_items_activity_id_idx" ON "daily_plan_items" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "daily_plan_items_category_id_idx" ON "daily_plan_items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "goals_category_id_idx" ON "goals" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "goals_activity_id_idx" ON "goals" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "routine_completions_user_completed_at_idx" ON "routine_completions" USING btree ("user_id","completed_at");--> statement-breakpoint
CREATE INDEX "routine_completions_linked_session_idx" ON "routine_completions" USING btree ("linked_activity_session_id");--> statement-breakpoint
CREATE INDEX "routine_groups_category_id_idx" ON "routine_groups" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "routines_category_id_idx" ON "routines" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "routines_activity_id_idx" ON "routines" USING btree ("activity_id");--> statement-breakpoint
ALTER TABLE "routine_completions" ADD CONSTRAINT "routine_completions_duration_nonneg_chk" CHECK ("routine_completions"."actual_duration_seconds" IS NULL OR "routine_completions"."actual_duration_seconds" >= 0);--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_recurrence_consistency_chk" CHECK (("routines"."recurrence_type" = 'DAYS_INTERVAL' AND "routines"."frequency_days" IS NOT NULL) OR ("routines"."recurrence_type" = 'WEEKLY_DAYS' AND "routines"."target_days_of_week" IS NOT NULL AND cardinality("routines"."target_days_of_week") > 0));