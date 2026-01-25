-- Add health monitoring columns to runs table
ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "last_heartbeat_at" timestamp with time zone;
ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "last_log_at" timestamp with time zone;
ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "recovery_attempts" integer DEFAULT 0;
ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "pod_name" varchar(63);
ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "pod_namespace" varchar(63);

-- Create indexes for health monitoring queries
CREATE INDEX IF NOT EXISTS "runs_last_heartbeat_at_idx" ON "runs" ("last_heartbeat_at");
CREATE INDEX IF NOT EXISTS "runs_last_log_at_idx" ON "runs" ("last_log_at");

-- Create health event type enum
DO $$ BEGIN
    CREATE TYPE health_event_type AS ENUM (
        'stuck_run_detected',
        'recovery_attempted',
        'recovery_succeeded',
        'recovery_failed',
        'orphan_pod_cleaned',
        'worker_stalled',
        'queue_backed_up'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Create system health events table
CREATE TABLE IF NOT EXISTS "system_health_events" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "event_type" health_event_type NOT NULL,
    "run_id" uuid REFERENCES "runs"("id") ON DELETE SET NULL,
    "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
    "org_id" uuid REFERENCES "organizations"("id") ON DELETE SET NULL,
    "details" jsonb,
    "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Create indexes for system health events
CREATE INDEX IF NOT EXISTS "system_health_events_event_type_idx" ON "system_health_events" ("event_type");
CREATE INDEX IF NOT EXISTS "system_health_events_run_id_idx" ON "system_health_events" ("run_id");
CREATE INDEX IF NOT EXISTS "system_health_events_project_id_idx" ON "system_health_events" ("project_id");
CREATE INDEX IF NOT EXISTS "system_health_events_created_at_idx" ON "system_health_events" ("created_at");
