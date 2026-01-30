-- Add field to track manual stories
ALTER TABLE stories ADD COLUMN is_manual BOOLEAN NOT NULL DEFAULT FALSE;

-- Add index for manual stories
CREATE INDEX stories_is_manual_idx ON stories(is_manual) WHERE is_manual = TRUE;

-- Add field to track PM review status
ALTER TABLE stories ADD COLUMN pm_reviewed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE stories ADD COLUMN pm_review_notes TEXT[];
