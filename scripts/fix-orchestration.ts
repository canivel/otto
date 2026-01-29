/**
 * Fix the orchestration config for the Weather Dashboard project
 */
import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function fixOrchestration() {
  const db = getDb();

  // Find the Weather Dashboard project
  const allProjects = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));

  if (allProjects.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = allProjects[0];
  console.log(`Found project: ${project.name} (${project.id})`);

  // Update the orchestration config to be active
  const result = await db
    .update(projectOrchestration)
    .set({
      status: 'active',
      maxConcurrentRuns: 2,
      activeRunCount: 0,
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, project.id))
    .returning();

  if (result.length > 0) {
    console.log('Updated orchestration config:');
    console.log(`  Status: ${result[0].status}`);
    console.log(`  Max Concurrent Runs: ${result[0].maxConcurrentRuns}`);
    console.log(`  Active Run Count: ${result[0].activeRunCount}`);
  } else {
    console.log('No orchestration config found to update');
  }

  // Also check current state
  const orchConfigs = await db.select().from(projectOrchestration);
  console.log('\nAll orchestration configs:');
  for (const orch of orchConfigs) {
    console.log(`  Project ${orch.projectId}: status=${orch.status}, maxRuns=${orch.maxConcurrentRuns}, activeRuns=${orch.activeRunCount}`);
  }

  process.exit(0);
}

fixOrchestration().catch(console.error);
