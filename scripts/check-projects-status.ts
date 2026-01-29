/**
 * Check all projects and their orchestration status
 */
import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration, runs, prds } from '../src/db/schema/index.js';
import { eq, desc } from 'drizzle-orm';

async function checkProjectsStatus() {
  const db = getDb();

  // Get all projects with their orchestration
  const allProjects = await db.select().from(projects);

  console.log('=== All Projects ===\n');

  for (const project of allProjects) {
    console.log(`Project: ${project.name}`);
    console.log(`  ID: ${project.id}`);
    console.log(`  Repo: ${project.repoFullName || 'NOT SET'}`);
    console.log(`  Status: ${project.status}`);

    // Get orchestration config
    const [orch] = await db
      .select()
      .from(projectOrchestration)
      .where(eq(projectOrchestration.projectId, project.id));

    if (orch) {
      console.log(`  Orchestration:`);
      console.log(`    - Status: ${orch.status}`);
      console.log(`    - Max Concurrent: ${orch.maxConcurrentRuns}`);
      console.log(`    - Active Runs: ${orch.activeRunCount}`);
      if (orch.pausedReason) {
        console.log(`    - Paused Reason: ${orch.pausedReason}`);
      }
    } else {
      console.log(`  Orchestration: NOT CONFIGURED`);
    }

    // Check for PRDs (stories are linked to PRDs)
    const projectPrds = await db
      .select()
      .from(prds)
      .where(eq(prds.projectId, project.id));

    console.log(`  PRDs: ${projectPrds.length} total`);

    // Check recent runs
    const projectRuns = await db
      .select()
      .from(runs)
      .where(eq(runs.projectId, project.id))
      .orderBy(desc(runs.createdAt))
      .limit(5);

    console.log(`  Recent Runs: ${projectRuns.length}`);
    for (const run of projectRuns) {
      console.log(`    - ${run.id.slice(0, 8)}: ${run.status} (${run.createdAt})`);
      if (run.error) {
        console.log(`      Error: ${run.error.slice(0, 100)}`);
      }
    }

    console.log('');
  }

  process.exit(0);
}

checkProjectsStatus().catch(console.error);
