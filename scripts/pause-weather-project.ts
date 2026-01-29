/**
 * Pause the Weather Dashboard project orchestration and fix missing repo
 */
import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function pauseProject() {
  const db = getDb();

  // Find the Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = weatherProject[0];
  console.log(`\n=== Pausing Weather Dashboard Project ===`);
  console.log(`Project ID: ${project.id}`);

  // Pause the orchestration
  const result = await db
    .update(projectOrchestration)
    .set({
      status: 'paused',
      pausedReason: 'No GitHub repository configured',
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, project.id))
    .returning();

  if (result.length > 0) {
    console.log('Orchestration paused successfully');
    console.log(`Status: ${result[0].status}`);
    console.log(`Reason: ${result[0].pausedReason}`);
  }

  console.log('\nTo resume, you need to:');
  console.log('1. Create a GitHub repository for the project');
  console.log('2. Update the project with the repo URL');
  console.log('3. Resume the orchestration');

  process.exit(0);
}

pauseProject().catch(console.error);
