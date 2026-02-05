-- Skills system migration
-- Adds skills table and agent_type_skills mapping table

-- Skills table: stores skill definitions at platform, org, or project level
CREATE TABLE IF NOT EXISTS "skills" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "org_id" uuid REFERENCES "organizations"("id") ON DELETE CASCADE,
  "project_id" uuid REFERENCES "projects"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "description" text NOT NULL,
  "content" text NOT NULL,
  "category" varchar(100),
  "is_active" boolean NOT NULL DEFAULT true,
  "metadata" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Indexes for skills table
CREATE INDEX IF NOT EXISTS "skills_org_id_idx" ON "skills" ("org_id");
CREATE INDEX IF NOT EXISTS "skills_project_id_idx" ON "skills" ("project_id");
CREATE INDEX IF NOT EXISTS "skills_name_idx" ON "skills" ("name");
CREATE INDEX IF NOT EXISTS "skills_category_idx" ON "skills" ("category");
CREATE INDEX IF NOT EXISTS "skills_is_active_idx" ON "skills" ("is_active");
CREATE UNIQUE INDEX IF NOT EXISTS "skills_scope_name_unique" ON "skills" ("org_id", "project_id", "name");

-- Agent type skills mapping table
CREATE TABLE IF NOT EXISTS "agent_type_skills" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "agent_type" "agent_type" NOT NULL,
  "skill_name" varchar(255) NOT NULL,
  "priority" integer NOT NULL DEFAULT 0
);

-- Indexes for agent_type_skills table
CREATE INDEX IF NOT EXISTS "agent_type_skills_agent_type_idx" ON "agent_type_skills" ("agent_type");
CREATE INDEX IF NOT EXISTS "agent_type_skills_skill_name_idx" ON "agent_type_skills" ("skill_name");
CREATE UNIQUE INDEX IF NOT EXISTS "agent_type_skills_unique" ON "agent_type_skills" ("agent_type", "skill_name");
