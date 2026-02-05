-- Bug Reports: user-submitted bugs/errors triaged by PM agent

-- Bug severity enum
DO $$ BEGIN
  CREATE TYPE "bug_severity" AS ENUM('critical', 'high', 'medium', 'low');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Bug status enum
DO $$ BEGIN
  CREATE TYPE "bug_status" AS ENUM('new', 'triaging', 'triaged', 'story_created', 'resolved', 'wont_fix');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "bug_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "error_logs" text,
  "repro_steps" text,
  "severity" "bug_severity" NOT NULL DEFAULT 'medium',
  "status" "bug_status" NOT NULL DEFAULT 'new',
  "pm_analysis" text,
  "story_id" uuid REFERENCES "stories"("id") ON DELETE SET NULL,
  "priority" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "bug_reports_project_id_idx" ON "bug_reports" ("project_id");
CREATE INDEX IF NOT EXISTS "bug_reports_project_status_idx" ON "bug_reports" ("project_id", "status");
