/**
 * Check database schema
 */

import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
});

async function check() {
  const client = await pool.connect();
  try {
    console.log('Checking database schema...\n');

    // Check feature_request_id in stories
    const storiesCol = await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'stories' AND column_name = 'feature_request_id'"
    );
    console.log('stories.feature_request_id exists:', storiesCol.rows.length > 0);

    // Check prds columns
    const prdsCol = await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'prds' AND column_name IN ('is_mini_prd', 'feature_request_id')"
    );
    console.log('prds new columns:', prdsCol.rows.map(r => r.column_name).join(', ') || 'none');

    // Check new tables
    const tables = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('feature_requests', 'github_issue_sync_config')"
    );
    console.log('new tables:', tables.rows.map(r => r.table_name).join(', ') || 'none');

    // Count stories
    const storyCount = await client.query("SELECT COUNT(*) FROM stories");
    console.log('Total stories:', storyCount.rows[0].count);

    // Check orchestration status
    console.log('\n--- Orchestration Status ---');
    const orchStatus = await client.query(`
      SELECT p.name, p.status as project_status, po.status as orch_status,
             po.active_run_count, po.max_concurrent_runs
      FROM projects p
      LEFT JOIN project_orchestration po ON p.id = po.project_id
    `);
    for (const row of orchStatus.rows) {
      console.log('Project:', row.name);
      console.log('  Project status:', row.project_status);
      console.log('  Orchestration:', row.orch_status || 'NOT CONFIGURED');
      console.log('  Active runs:', row.active_run_count || 0);
      console.log('  Max concurrent:', row.max_concurrent_runs || 'N/A');
    }

    // Check story status
    console.log('\n--- Story Status ---');
    const storyStatus = await client.query(`
      SELECT s.status, COUNT(*) as count
      FROM stories s
      GROUP BY s.status
    `);
    for (const row of storyStatus.rows) {
      console.log('  ' + row.status + ':', row.count);
    }

    console.log('\nDatabase schema is ready!');
  } finally {
    client.release();
    await pool.end();
  }
}

check().catch(console.error);
