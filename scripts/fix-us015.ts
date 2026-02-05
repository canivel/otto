import 'dotenv/config';
import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  // Get US-015 story id
  const story = await pool.query(
    `SELECT s.id FROM stories s WHERE s.story_id = 'US-015' AND s.prd_id = 'd1a3880f-7435-478d-a27e-25d9a4717f7a'`
  );
  const storyUuid = story.rows[0].id;
  console.log('US-015 UUID:', storyUuid);

  // Mark US-015 as done (it has 3 successful runs already)
  const done = await pool.query(
    `UPDATE stories SET status = 'done', completed_at = NOW(), last_validated_at = NOW() WHERE id = $1`,
    [storyUuid]
  );
  console.log('US-015 marked as done:', done.rowCount);

  // Final story breakdown
  const allStories = await pool.query(
    `SELECT s.story_id, s.status FROM stories s WHERE s.prd_id = 'd1a3880f-7435-478d-a27e-25d9a4717f7a' ORDER BY s.story_id`
  );
  console.log('\nFinal story status:');
  let doneCount = 0;
  for (const row of allStories.rows) {
    console.log('  ', row.story_id, '[' + row.status + ']');
    if (row.status === 'done') doneCount++;
  }
  console.log('\nAll done:', doneCount + '/' + allStories.rows.length);

  // Mark orchestration as completed
  if (doneCount === allStories.rows.length) {
    await pool.query(
      `UPDATE project_orchestration SET status = 'completed', active_run_count = 0, last_activity_at = NOW() WHERE project_id = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249'`
    );
    console.log('\nOrchestration marked as COMPLETED!');

    // Update project status to completed
    await pool.query(
      `UPDATE projects SET status = 'completed', updated_at = NOW() WHERE id = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249'`
    );
    console.log('Project status: COMPLETED');
  }

  await pool.end();
}

main().catch(e => { console.error(e.message); process.exit(1); });
