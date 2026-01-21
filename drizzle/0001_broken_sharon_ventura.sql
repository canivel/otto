CREATE TYPE "public"."agent" AS ENUM('claude', 'openai');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('active', 'archived', 'paused');--> statement-breakpoint
CREATE TYPE "public"."story_status" AS ENUM('open', 'in_progress', 'done', 'blocked');--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"slug" varchar(255) NOT NULL,
	"description" text,
	"github_repo_url" varchar(2048),
	"github_installation_id" varchar(255),
	"default_branch" varchar(255) DEFAULT 'main',
	"default_agent" "agent" DEFAULT 'claude',
	"status" "project_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_org_slug_unique" UNIQUE("org_id","slug")
);
--> statement-breakpoint
CREATE TABLE "prds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prds_project_version_unique" UNIQUE("project_id","version")
);
--> statement-breakpoint
CREATE TABLE "stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prd_id" uuid NOT NULL,
	"story_id" varchar(50) NOT NULL,
	"title" varchar(500) NOT NULL,
	"description" text,
	"status" "story_status" DEFAULT 'open' NOT NULL,
	"depends_on" text[],
	"acceptance_criteria" text[],
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stories_prd_story_id_unique" UNIQUE("prd_id","story_id")
);
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prds" ADD CONSTRAINT "prds_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stories" ADD CONSTRAINT "stories_prd_id_prds_id_fk" FOREIGN KEY ("prd_id") REFERENCES "public"."prds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_org_id_idx" ON "projects" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "projects_slug_idx" ON "projects" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "prds_project_id_idx" ON "prds" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "prds_version_idx" ON "prds" USING btree ("version");--> statement-breakpoint
CREATE INDEX "stories_prd_id_idx" ON "stories" USING btree ("prd_id");--> statement-breakpoint
CREATE INDEX "stories_story_id_idx" ON "stories" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "stories_status_idx" ON "stories" USING btree ("status");