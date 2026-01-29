-- Add auto-remediation event types to health_event_type enum
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'auto_remediation_succeeded';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'auto_remediation_failed';
ALTER TYPE health_event_type ADD VALUE IF NOT EXISTS 'projects_auto_paused';
