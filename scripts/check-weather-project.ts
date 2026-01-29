/**
 * Check Weather Dashboard project details
 */
import { getDb } from '../src/db/index.js';
import { projects, runs, stories } from '../src/db/schema/index.js';
import { eq, desc } from 'drizzle-orm';

async function checkProject() {
  const db = getDb();

  // Get the Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = weatherProject[0];
  console.log('\n=== WEATHER DASHBOARD PROJECT ===');
  console.log(`ID: ${project.id}`);
  console.log(`Name: ${project.name}`);
  console.log(`Slug: ${project.slug}`);
  console.log(`Description: ${project.description?.substring(0, 100)}...`);
  console.log(`Status: ${project.status}`);
  console.log(`Repo URL: ${project.repoUrl || project.githubRepoUrl || 'NOT SET'}`);
  console.log(`Default Branch: ${project.defaultBranch || 'main'}`);
  console.log(`Default Agent: ${project.defaultAgent || 'claude'}`);
  console.log(`GitHub Installation ID: ${project.githubInstallationId || 'NOT SET'}`);

  // Get recent runs
  const projectRuns = await db.select().from(runs)
    .where(eq(runs.projectId, project.id))
    .orderBy(desc(runs.createdAt))
    .limit(5);

  console.log('\n=== RECENT RUNS ===');
  for (const run of projectRuns) {
    const story = run.storyId ? await db.select().from(stories).where(eq(stories.id, run.storyId)) : [];
    console.log(`- Run ${run.id.substring(0, 8)}`);
    console.log(`  Status: ${run.status}`);
    console.log(`  Story: ${story[0]?.title || 'Unknown'}`);
    console.log(`  Error: ${run.error || 'none'}`);
    console.log(`  Metadata: ${JSON.stringify(run.metadata, null, 2)}`);
    console.log('');
  }

  process.exit(0);
}

checkProject().catch(console.error);
