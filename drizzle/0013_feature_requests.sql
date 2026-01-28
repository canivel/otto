-- Feature Request & Issue Management System
-- Enables running Otto process on existing projects via feature requests and GitHub issues

-- Feature request source enum
DO $$ BEGIN
    CREATE TYPE feature_request_source AS ENUM ('manual', 'github_issue');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Feature request status enum
DO $$ BEGIN
    CREATE TYPE feature_request_status AS ENUM (
        'pending',
        'processing',
        'prd_generated',
        'stories_created',
        'in_progress',
        'completed',
        'rejected'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Issue sync direction enum
DO $$ BEGIN
    CREATE TYPE issue_sync_direction AS ENUM ('import_only', 'export_only', 'bidirectional');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Feature requests table
CREATE TABLE IF NOT EXISTS "feature_requests" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,

    -- Source tracking
    "source" feature_request_source NOT NULL DEFAULT 'manual',
    "github_issue_id" bigint,
    "github_issue_number" integer,
    "github_issue_url" varchar(2048),

    -- Content
    "title" varchar(500) NOT NULL,
    "description" text,
    "labels" text[],
    "milestone" varchar(255),

    -- Processing state
    "status" feature_request_status NOT NULL DEFAULT 'pending',

    -- Generated content
    "mini_prd_id" uuid REFERENCES "prds"("id") ON DELETE SET NULL,

    -- Priority (0-100, matches story priority)
    "priority" integer NOT NULL DEFAULT 50,

    -- Submitter info
    "submitted_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
    "github_author" varchar(255),

    -- Timestamps
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
    "processed_at" timestamp with time zone,
    "completed_at" timestamp with time zone
);

-- Feature requests indexes
CREATE INDEX IF NOT EXISTS "feature_requests_project_id_idx" ON "feature_requests" ("project_id");
CREATE INDEX IF NOT EXISTS "feature_requests_status_idx" ON "feature_requests" ("status");
CREATE INDEX IF NOT EXISTS "feature_requests_github_issue_idx" ON "feature_requests" ("github_issue_id");
CREATE INDEX IF NOT EXISTS "feature_requests_priority_status_idx" ON "feature_requests" ("status", "priority" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "feature_requests_github_issue_unique" ON "feature_requests" ("project_id", "github_issue_id") WHERE "github_issue_id" IS NOT NULL;

-- GitHub issue sync config table
CREATE TABLE IF NOT EXISTS "github_issue_sync_config" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE UNIQUE,

    -- Sync settings
    "enabled" boolean NOT NULL DEFAULT false,
    "sync_direction" issue_sync_direction NOT NULL DEFAULT 'bidirectional',

    -- Filter settings
    "label_filter" text[],
    "auto_create_from_labels" text[],
    "completion_label" varchar(255) DEFAULT 'done',

    -- Webhook tracking
    "webhook_id" varchar(255),
    "webhook_secret" text,

    -- Timestamps
    "last_sync_at" timestamp with time zone,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- GitHub issue sync config indexes
CREATE INDEX IF NOT EXISTS "github_issue_sync_config_project_idx" ON "github_issue_sync_config" ("project_id");
CREATE INDEX IF NOT EXISTS "github_issue_sync_config_enabled_idx" ON "github_issue_sync_config" ("enabled");

-- Add feature_request_id to stories
ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "feature_request_id" uuid REFERENCES "feature_requests"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "stories_feature_request_id_idx" ON "stories" ("feature_request_id");

-- Add mini-PRD tracking to prds
ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "is_mini_prd" boolean DEFAULT false;
ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "feature_request_id" uuid REFERENCES "feature_requests"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "prds_feature_request_id_idx" ON "prds" ("feature_request_id");
CREATE INDEX IF NOT EXISTS "prds_is_mini_prd_idx" ON "prds" ("is_mini_prd");

-- Extend health event types for feature requests
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'feature_request_created';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'feature_request_processing';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'feature_request_completed';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'feature_request_failed';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'github_issue_synced';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'github_issue_closed';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'mini_prd_generated';

-- PM Agent Monitor health event types
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'pm_health_check_healthy';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'pm_health_check_warning';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'pm_health_check_critical';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'pm_remediation_succeeded';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'pm_remediation_failed';
