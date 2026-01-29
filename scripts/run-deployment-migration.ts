/**
 * Run deployment system migration
 */

import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';

const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
});

async function runMigration() {
  const migrationPath = path.join(process.cwd(), 'drizzle', '0010_deployment_system.sql');

  if (!fs.existsSync(migrationPath)) {
    console.error('Migration file not found:', migrationPath);
    process.exit(1);
  }

  const sql = fs.readFileSync(migrationPath, 'utf-8');

  console.log('Running deployment system migration...');

  const client = await pool.connect();
  try {
    // Run the entire migration
    await client.query(sql);
    console.log('Migration completed successfully!');

    // Verify tables were created
    const tables = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE '%deployment%'"
    );
    console.log('\nDeployment tables created:');
    for (const row of tables.rows) {
      console.log('  -', row.table_name);
    }
  } catch (err: any) {
    if (err.message.includes('already exists') || err.message.includes('duplicate')) {
      console.log('Some objects already exist, checking for missing tables...');

      // Try to create missing tables individually
      const statements = [
        // Create enums
        `DO $$ BEGIN CREATE TYPE deployment_provider_type AS ENUM ('vercel', 'railway', 'supabase', 'aws_ecs', 'aws_lambda', 'aws_s3_cloudfront', 'gcp_cloud_run', 'gcp_firebase', 'azure_app_service', 'azure_static_web_apps'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
        `DO $$ BEGIN CREATE TYPE project_type AS ENUM ('frontend', 'backend', 'fullstack', 'static', 'api'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
        `DO $$ BEGIN CREATE TYPE iac_tool AS ENUM ('terraform', 'pulumi', 'none'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
        `DO $$ BEGIN CREATE TYPE environment_type AS ENUM ('development', 'staging', 'production'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
        `DO $$ BEGIN CREATE TYPE deployment_status AS ENUM ('pending', 'building', 'deploying', 'succeeded', 'failed', 'cancelled', 'rolled_back'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
        `DO $$ BEGIN CREATE TYPE deployment_trigger AS ENUM ('auto_merge', 'manual', 'preview', 'rollback'); EXCEPTION WHEN duplicate_object THEN null; END $$`,
      ];

      for (const stmt of statements) {
        try {
          await client.query(stmt);
        } catch (e) {
          // Ignore errors
        }
      }

      // Now try the full migration again
      try {
        await client.query(sql);
        console.log('Migration completed on second attempt!');
      } catch (e2: any) {
        console.error('Migration error:', e2.message);
      }
    } else {
      console.error('Migration error:', err.message);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration().catch(console.error);
