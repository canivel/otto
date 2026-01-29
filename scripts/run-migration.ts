/**
 * Run SQL migration directly
 */

import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';

const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
});

async function runMigration() {
  const migrationPath = path.join(process.cwd(), 'drizzle', '0013_feature_requests.sql');

  if (!fs.existsSync(migrationPath)) {
    console.error('Migration file not found:', migrationPath);
    process.exit(1);
  }

  const sql = fs.readFileSync(migrationPath, 'utf-8');

  console.log('Running migration as a single script...');

  const client = await pool.connect();
  try {
    // Run the entire migration as a single statement
    await client.query(sql);
    console.log('Migration completed successfully!');
  } catch (err: any) {
    console.error('Migration error:', err.message);
    console.log('\\nTrying to run statements individually...');

    // Try to extract and run safe individual statements
    const statements = [
      // Create enums
      `DO $$ BEGIN CREATE TYPE feature_request_source AS ENUM ('manual', 'github_issue'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
      `DO $$ BEGIN CREATE TYPE feature_request_status AS ENUM ('pending', 'processing', 'prd_generated', 'stories_created', 'in_progress', 'completed', 'rejected'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
      `DO $$ BEGIN CREATE TYPE issue_sync_direction AS ENUM ('import_only', 'export_only', 'bidirectional'); EXCEPTION WHEN duplicate_object THEN null; END $$`,

      // Create feature_requests table
      `CREATE TABLE IF NOT EXISTS "feature_requests" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
        "source" feature_request_source NOT NULL DEFAULT 'manual',
        "github_issue_id" bigint,
        "github_issue_number" integer,
        "github_issue_url" varchar(2048),
        "title" varchar(500) NOT NULL,
        "description" text,
        "labels" text[],
        "milestone" varchar(255),
        "status" feature_request_status NOT NULL DEFAULT 'pending',
        "mini_prd_id" uuid,
        "priority" integer NOT NULL DEFAULT 50,
        "submitted_by" uuid,
        "github_author" varchar(255),
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
        "processed_at" timestamp with time zone,
        "completed_at" timestamp with time zone
      )`,

      // Create github_issue_sync_config table
      `CREATE TABLE IF NOT EXISTS "github_issue_sync_config" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE UNIQUE,
        "enabled" boolean NOT NULL DEFAULT false,
        "sync_direction" issue_sync_direction NOT NULL DEFAULT 'bidirectional',
        "label_filter" text[],
        "auto_create_from_labels" text[],
        "completion_label" varchar(255) DEFAULT 'done',
        "webhook_id" varchar(255),
        "webhook_secret" text,
        "last_sync_at" timestamp with time zone,
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp with time zone NOT NULL DEFAULT now()
      )`,

      // Add columns to stories
      `ALTER TABLE "stories" ADD COLUMN IF NOT EXISTS "feature_request_id" uuid REFERENCES "feature_requests"("id") ON DELETE SET NULL`,

      // Add columns to prds
      `ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "is_mini_prd" boolean DEFAULT false`,
      `ALTER TABLE "prds" ADD COLUMN IF NOT EXISTS "feature_request_id" uuid REFERENCES "feature_requests"("id") ON DELETE SET NULL`,
    ];

    for (const stmt of statements) {
      try {
        console.log('Running:', stmt.substring(0, 60) + '...');
        await client.query(stmt);
        console.log('  OK');
      } catch (e: any) {
        if (e.message.includes('already exists') || e.message.includes('duplicate')) {
          console.log('  (already exists)');
        } else {
          console.error('  Error:', e.message);
        }
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration().catch(console.error);
