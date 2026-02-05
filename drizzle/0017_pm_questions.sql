-- PM Questions: questions raised by PM agent during PRD analysis

-- Question type enum
DO $$ BEGIN
  CREATE TYPE "question_type" AS ENUM('secret', 'config', 'clarification', 'approval');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Question status enum
DO $$ BEGIN
  CREATE TYPE "question_status" AS ENUM('pending', 'answered', 'skipped', 'auto_resolved');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "pm_questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "prd_id" uuid REFERENCES "prds"("id") ON DELETE CASCADE,
  "story_id" uuid REFERENCES "stories"("id") ON DELETE CASCADE,
  "question" text NOT NULL,
  "question_type" "question_type" NOT NULL DEFAULT 'clarification',
  "context" text,
  "secret_key" varchar(255),
  "answer" text,
  "answer_encryption_iv" varchar(32),
  "answer_encryption_tag" varchar(32),
  "status" "question_status" NOT NULL DEFAULT 'pending',
  "is_blocking" boolean NOT NULL DEFAULT false,
  "priority" integer NOT NULL DEFAULT 50,
  "created_by" varchar(50) NOT NULL DEFAULT 'pm_agent',
  "answered_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "pm_questions_project_status_idx" ON "pm_questions" ("project_id", "status");
CREATE INDEX IF NOT EXISTS "pm_questions_prd_id_idx" ON "pm_questions" ("prd_id");
CREATE INDEX IF NOT EXISTS "pm_questions_story_id_idx" ON "pm_questions" ("story_id");
