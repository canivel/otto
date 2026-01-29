/**
 * Generate PRD for the Weather Dashboard project
 */
import { getDb } from '../src/db/index.js';
import { projects, users, organizations, memberships } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { generatePrd, isLlmConfigured } from '../src/services/llmService.js';
import { createOrUpdatePrd, type PrdContent, type AuditContext } from '../src/services/prdService.js';

async function generateProjectPrd() {
  const db = getDb();

  // Find the Weather Dashboard project
  const allProjects = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));

  if (allProjects.length === 0) {
    console.error('Weather Dashboard App not found');
    process.exit(1);
  }

  const project = allProjects[0];
  console.log(`\n=== Generating PRD for: ${project.name} ===\n`);

  // Get user and org for audit context
  const allUsers = await db.select().from(users);
  const user = allUsers[0];
  const allOrgs = await db.select().from(organizations);
  const org = allOrgs[0];

  if (!user || !org) {
    console.error('User or org not found');
    process.exit(1);
  }

  // Check if Claude CLI is available
  const llmAvailable = await isLlmConfigured();
  if (!llmAvailable) {
    console.error('Claude CLI not available. Please ensure claude is installed.');
    process.exit(1);
  }

  console.log('Claude CLI is available, starting PRD generation...\n');

  try {
    // Generate PRD using Claude
    const generatedPrd = await generatePrd({
      projectName: project.name,
      projectId: project.id,
      userDescription: project.description || 'A weather dashboard application',
      onLog: (message, type) => {
        const prefix = type === 'error' ? '[ERROR]' : type === 'success' ? '[SUCCESS]' : '[PROGRESS]';
        console.log(`${prefix} ${message}`);
      },
    });

    console.log('\n=== PRD Generation Complete ===');
    console.log(`Stories generated: ${generatedPrd.stories.length}`);
    console.log('\nStories:');
    generatedPrd.stories.forEach((s, i) => {
      console.log(`  ${i + 1}. ${s.title}`);
    });

    // Save PRD to database
    console.log('\nSaving PRD to database...');

    const auditContext: AuditContext = {
      userId: user.id,
      orgId: org.id,
    };

    const prdContent: PrdContent = {
      version: generatedPrd.version,
      project: generatedPrd.project,
      overview: generatedPrd.overview,
      goals: generatedPrd.goals,
      nonGoals: generatedPrd.nonGoals,
      successMetrics: generatedPrd.successMetrics,
      openQuestions: generatedPrd.openQuestions,
      stack: generatedPrd.stack,
      rules: generatedPrd.rules,
      qualityGates: generatedPrd.qualityGates,
      stories: generatedPrd.stories,
    };

    if (generatedPrd.routes) prdContent.routes = generatedPrd.routes;
    if (generatedPrd.uiNotes) prdContent.uiNotes = generatedPrd.uiNotes;
    if (generatedPrd.dataModel) prdContent.dataModel = generatedPrd.dataModel;

    await createOrUpdatePrd(project.id, prdContent, auditContext);

    console.log('\n=== PRD saved successfully! ===');
    console.log('\nThe orchestrator should now pick up the stories and start creating runs.');
    console.log('Check the server logs to monitor progress.');

  } catch (error) {
    console.error('Error generating PRD:', error);
    process.exit(1);
  }

  process.exit(0);
}

generateProjectPrd().catch(console.error);
