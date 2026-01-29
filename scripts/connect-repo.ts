/**
 * Connect a GitHub repo to the Weather Dashboard project
 */
import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration, githubInstallations } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function connectRepo() {
  const repoUrl = process.argv[2];

  if (!repoUrl) {
    console.error('Usage: npx tsx --env-file=.env scripts/connect-repo.ts <repo-url>');
    console.error('Example: npx tsx --env-file=.env scripts/connect-repo.ts https://github.com/canivel/weather-dashboard.git');
    process.exit(1);
  }

  const db = getDb();

  // Find the Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = weatherProject[0];
  console.log(`\n=== Connecting Repo to Weather Dashboard ===`);
  console.log(`Project ID: ${project.id}`);
  console.log(`Repo URL: ${repoUrl}`);

  // Check if there's a GitHub App installation for this org
  const installations = await db.select().from(githubInstallations).where(eq(githubInstallations.orgId, project.orgId));

  let installationId: string | null = null;
  if (installations.length > 0) {
    // Use the first installation
    installationId = installations[0].id;
    console.log(`\nUsing GitHub App installation: ${installations[0].accountLogin}`);
  } else {
    console.log('\nNo GitHub App installation found - repo must be public or you need to use a PAT');
  }

  // Update the project with the repo URL
  const result = await db
    .update(projects)
    .set({
      githubRepoUrl: repoUrl,
      githubInstallationId: installationId,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, project.id))
    .returning();

  if (result.length > 0) {
    console.log('\n=== Project Updated ===');
    console.log(`Repo URL: ${result[0].githubRepoUrl}`);
    console.log(`GitHub Installation ID: ${result[0].githubInstallationId || 'none'}`);
  }

  // Resume the orchestration
  console.log('\n=== Resuming Orchestration ===');
  const orchResult = await db
    .update(projectOrchestration)
    .set({
      status: 'active',
      pausedReason: null,
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, project.id))
    .returning();

  if (orchResult.length > 0) {
    console.log(`Status: ${orchResult[0].status}`);
    console.log('\nThe orchestrator will now pick up stories and create runs!');
    console.log('Watch the server logs to see progress.');
  }

  process.exit(0);
}

connectRepo().catch(console.error);
