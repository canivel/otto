-- PRD Review & Approval: add status, reviewedAt, reviewNotes to PRDs

-- PRD status enum
DO $$ BEGIN
  CREATE TYPE "prd_status" AS ENUM('draft', 'pending_review', 'approved', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Add review columns to prds table
ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "status" "prd_status" NOT NULL DEFAULT 'pending_review';
ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;
ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "review_notes" text;

-- Auto-approve existing PRDs so current projects keep working
UPDATE "prds" SET "status" = 'approved' WHERE "status" = 'pending_review';

-- Auto-approve all mini-PRDs (user-initiated features)
UPDATE "prds" SET "status" = 'approved' WHERE "is_mini_prd" = true;
