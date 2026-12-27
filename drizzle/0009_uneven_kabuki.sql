CREATE TABLE "user_ai_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"llm_use_custom" boolean DEFAULT false NOT NULL,
	"llm_base_url" text,
	"llm_model" text,
	"llm_api_key_enc" text,
	"llm_enable_thinking" boolean DEFAULT false NOT NULL,
	"mcp_use_custom_url" boolean DEFAULT false NOT NULL,
	"mcp_url" text,
	"mcp_token_enc" text,
	"mcp_token_prefix" text,
	"decision_use_custom" boolean DEFAULT false NOT NULL,
	"decision_model" text,
	"decision_api_key_enc" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_ai_settings" ADD CONSTRAINT "user_ai_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;