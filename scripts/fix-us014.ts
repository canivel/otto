import 'dotenv/config';
import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  // Get US-014 story id
  const story = await pool.query(
    `SELECT s.id FROM stories s WHERE s.story_id = 'US-014' AND s.prd_id = 'd1a3880f-7435-478d-a27e-25d9a4717f7a'`
  );
  const storyUuid = story.rows[0].id;
  console.log('US-014 UUID:', storyUuid);

  // Cancel all running runs for this story
  const cancel = await pool.query(
    `UPDATE runs SET status = 'failed', error_message = 'Cancelled: PM Monitor race condition duplicate', completed_at = NOW() WHERE story_id = $1 AND status = 'running'`,
    [storyUuid]
  );
  console.log('Cancelled running runs:', cancel.rowCount);

  // Mark US-014 as done (it already has 9 successful runs with commits)
  const done = await pool.query(
    `UPDATE stories SET status = 'done', completed_at = NOW(), last_validated_at = NOW() WHERE id = $1`,
    [storyUuid]
  );
  console.log('US-014 marked as done:', done.rowCount);

  // Check US-015
  const us015 = await pool.query(
    `SELECT s.id, s.title, s.status, s.depends_on FROM stories s WHERE s.story_id = 'US-015' AND s.prd_id = 'd1a3880f-7435-478d-a27e-25d9a4717f7a'`
  );
  const s015 = us015.rows[0];
  console.log('US-015 status:', s015.status, '| depends_on:', s015.depends_on);

  // Story breakdown
  const allStories = await pool.query(
    `SELECT s.status, COUNT(*)::int as cnt FROM stories s WHERE s.prd_id = 'd1a3880f-7435-478d-a27e-25d9a4717f7a' GROUP BY s.status`
  );
  console.log('\nStory breakdown:');
  let total = 0, doneCount = 0;
  for (const row of allStories.rows) {
    console.log('  ', row.status, ':', row.cnt);
    total += row.cnt;
    if (row.status === 'done') doneCount = row.cnt;
  }
  const progress = Math.round((doneCount / total) * 100);
  console.log('Progress:', progress + '%');

  // Update project progress
  await pool.query(
    `UPDATE projects SET progress = $1 WHERE id = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249'`,
    [progress]
  );
  console.log('Project progress updated to:', progress + '%');

  await pool.end();
}

main().catch(e => { console.error(e.message); process.exit(1); });
