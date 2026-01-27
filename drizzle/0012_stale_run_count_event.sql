-- Add stale_run_count_fixed event type
-- This event is logged when the orchestrator detects and fixes a stale activeRunCount

ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'stale_run_count_fixed';
