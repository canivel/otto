-- Add priority and PM feedback to stories
ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "priority" integer DEFAULT 50;
ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "pm_feedback" text[];
ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "validation_failures" integer DEFAULT 0;
ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "last_validated_at" timestamp with time zone;

-- Create index for priority-based queries
CREATE INDEX IF NOT EXISTS "stories_priority_status_idx" ON "stories" ("status", "priority" DESC);

-- Orchestration status enum
DO $$ BEGIN
    CREATE TYPE orchestration_status AS ENUM ('active', 'paused', 'blocked', 'completed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Project orchestration state
CREATE TABLE IF NOT EXISTS "project_orchestration" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "status" orchestration_status NOT NULL DEFAULT 'paused',
    "current_run_id" uuid REFERENCES "runs"("id") ON DELETE SET NULL,
    "max_concurrent_runs" integer DEFAULT 1,
    "active_run_count" integer DEFAULT 0,
    "last_activity_at" timestamp with time zone,
    "paused_reason" text,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
    UNIQUE("project_id")
);

-- Indexes for project orchestration
CREATE INDEX IF NOT EXISTS "project_orchestration_status_idx" ON "project_orchestration" ("status");
CREATE INDEX IF NOT EXISTS "project_orchestration_project_id_idx" ON "project_orchestration" ("project_id");

-- Agent work assignments tracking
CREATE TABLE IF NOT EXISTS "agent_work_assignments" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "agent_id" uuid NOT NULL REFERENCES "agents"("id") ON DELETE CASCADE,
    "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "story_id" uuid REFERENCES "stories"("id") ON DELETE SET NULL,
    "run_id" uuid REFERENCES "runs"("id") ON DELETE SET NULL,
    "status" varchar(20) NOT NULL DEFAULT 'assigned',
    "assigned_at" timestamp with time zone NOT NULL DEFAULT now(),
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone
);

-- Indexes for agent work assignments
CREATE INDEX IF NOT EXISTS "agent_work_assignments_agent_idx" ON "agent_work_assignments" ("agent_id", "status");
CREATE INDEX IF NOT EXISTS "agent_work_assignments_project_idx" ON "agent_work_assignments" ("project_id");
CREATE INDEX IF NOT EXISTS "agent_work_assignments_run_idx" ON "agent_work_assignments" ("run_id");

-- Extend health event types for orchestration
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'orchestrator_started';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'orchestrator_stopped';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'story_reopened';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'priority_changed';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'agent_assigned';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'work_picked';
