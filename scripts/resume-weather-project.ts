/**
 * Resume the Weather Dashboard project orchestration
 */
import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { hasValidClaudeCredentials } from '../src/services/claudeAuthService.js';

async function resumeProject() {
  const db = getDb();

  // Find the Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = weatherProject[0];
  console.log(`\n=== Resuming Weather Dashboard Project ===`);
  console.log(`Project ID: ${project.id}`);
  console.log(`Org ID: ${project.orgId}`);

  // Check if GitHub repo is configured
  if (!project.githubRepoUrl) {
    console.error('\n❌ No GitHub repository configured for this project');
    console.error('Please run: npx tsx --env-file=.env scripts/connect-repo.ts <repo-url>');
    process.exit(1);
  }
  console.log(`\n✓ GitHub Repo: ${project.githubRepoUrl}`);

  // Check if Claude credentials are valid
  const hasCredentials = await hasValidClaudeCredentials(project.orgId);
  if (!hasCredentials) {
    console.error('\n❌ Claude credentials are not valid (missing or expired)');
    console.error('Please upload fresh credentials via Settings > Claude Auth');
    process.exit(1);
  }
  console.log(`✓ Claude credentials are valid`);

  // Resume the orchestration
  const result = await db
    .update(projectOrchestration)
    .set({
      status: 'active',
      pausedReason: null,
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, project.id))
    .returning();

  if (result.length > 0) {
    console.log('\n=== Orchestration Resumed ===');
    console.log(`Status: ${result[0].status}`);
    console.log('\nThe orchestrator will now pick up stories and create runs.');
    console.log('Watch the server logs to see progress.');
  } else {
    console.error('No orchestration found for this project');
  }

  process.exit(0);
}

resumeProject().catch(console.error);
