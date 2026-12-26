CREATE TYPE "public"."todo_priority" AS ENUM('LOW', 'NORMAL', 'HIGH');--> statement-breakpoint
ALTER TYPE "public"."recurrence_type" ADD VALUE 'MONTHLY_DATE';--> statement-breakpoint
CREATE TABLE "activity_todo_checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"todo_id" uuid NOT NULL,
	"label" text NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routines" DROP CONSTRAINT "routines_recurrence_consistency_chk";--> statement-breakpoint
ALTER TABLE "activity_todos" ADD COLUMN "priority" "todo_priority" DEFAULT 'NORMAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_todos" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "target_day_of_month" smallint;--> statement-breakpoint
ALTER TABLE "activity_todo_checklist_items" ADD CONSTRAINT "activity_todo_checklist_items_todo_id_activity_todos_id_fk" FOREIGN KEY ("todo_id") REFERENCES "public"."activity_todos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_todo_checklist_todo_order_idx" ON "activity_todo_checklist_items" USING btree ("todo_id","sort_order");--> statement-breakpoint
CREATE INDEX "activity_todos_user_due_idx" ON "activity_todos" USING btree ("user_id","due_date");--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_target_day_of_month_chk" CHECK ("routines"."target_day_of_month" IS NULL OR ("routines"."target_day_of_month" >= 1 AND "routines"."target_day_of_month" <= 31));--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_recurrence_consistency_chk" CHECK (("routines"."recurrence_type"::text = 'DAYS_INTERVAL' AND "routines"."frequency_days" IS NOT NULL) OR ("routines"."recurrence_type"::text = 'WEEKLY_DAYS' AND "routines"."target_days_of_week" IS NOT NULL AND cardinality("routines"."target_days_of_week") > 0) OR ("routines"."recurrence_type"::text = 'MONTHLY_DATE' AND "routines"."target_day_of_month" IS NOT NULL AND "routines"."target_day_of_month" >= 1 AND "routines"."target_day_of_month" <= 31));