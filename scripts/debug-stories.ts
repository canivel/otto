/**
 * Debug stories and orchestration
 */

import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
});

async function debug() {
  const client = await pool.connect();
  try {
    console.log('--- Stories by Project ---');
    const storiesByProject = await client.query(`
      SELECT
        p.id as project_id,
        p.name as project_name,
        s.status as story_status,
        COUNT(*) as count
      FROM stories s
      JOIN prds pr ON s.prd_id = pr.id
      JOIN projects p ON pr.project_id = p.id
      GROUP BY p.id, p.name, s.status
      ORDER BY p.name, s.status
    `);

    let currentProject = '';
    for (const row of storiesByProject.rows) {
      if (row.project_name !== currentProject) {
        currentProject = row.project_name;
        console.log(`\nProject: ${row.project_name} (${row.project_id})`);
      }
      console.log(`  ${row.story_status}: ${row.count}`);
    }

    console.log('\n--- Orchestration Status ---');
    const orch = await client.query(`
      SELECT
        p.id,
        p.name,
        po.status as orch_status
      FROM projects p
      LEFT JOIN project_orchestration po ON p.id = po.project_id
    `);
    for (const row of orch.rows) {
      console.log(`${row.name}: ${row.orch_status || 'NOT CONFIGURED'}`);
    }

  } finally {
    client.release();
    await pool.end();
  }
}

debug().catch(console.error);
