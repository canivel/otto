/**
 * Check details of new runs for Weather Dashboard
 */
import { getDb } from '../src/db/index.js';
import { runs, stories, projects } from '../src/db/schema/index.js';
import { eq, desc, and } from 'drizzle-orm';

async function checkNewRuns() {
  const db = getDb();

  // Get the Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = weatherProject[0];
  console.log(`\n=== Runs for: ${project.name} ===\n`);

  // Get all runs for this project
  const projectRuns = await db.select().from(runs)
    .where(eq(runs.projectId, project.id))
    .orderBy(desc(runs.createdAt));

  console.log(`Total runs: ${projectRuns.length}\n`);

  for (const run of projectRuns) {
    // Get the story for this run
    let storyTitle = 'Unknown';
    if (run.storyId) {
      const storyResult = await db.select().from(stories).where(eq(stories.id, run.storyId));
      if (storyResult.length > 0) {
        storyTitle = storyResult[0].title || 'Untitled';
      }
    }

    console.log(`Run ID: ${run.id}`);
    console.log(`  Story: ${storyTitle}`);
    console.log(`  Status: ${run.status}`);
    console.log(`  Agent: ${run.agent}`);
    console.log(`  Created: ${run.createdAt}`);
    console.log(`  Started: ${run.startedAt || 'not started'}`);
    console.log(`  Completed: ${run.completedAt || 'not completed'}`);
    console.log(`  Error: ${run.error || 'none'}`);
    console.log(`  Metadata: ${JSON.stringify(run.metadata, null, 2)}`);
    if (run.logs) {
      console.log(`  Logs (first 500 chars): ${run.logs.substring(0, 500)}`);
    }
    console.log('---\n');
  }

  process.exit(0);
}

checkNewRuns().catch(console.error);
