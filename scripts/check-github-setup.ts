/**
 * Check GitHub App installations and show how to connect a repo
 */
import { getDb } from '../src/db/index.js';
import { githubInstallations, organizations, projects } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function checkGitHubSetup() {
  const db = getDb();

  // Get all organizations
  const orgs = await db.select().from(organizations);
  console.log('\n=== ORGANIZATIONS ===');
  for (const org of orgs) {
    console.log(`- ${org.name} (${org.id})`);
  }

  // Get GitHub installations
  const installations = await db.select().from(githubInstallations);
  console.log('\n=== GITHUB APP INSTALLATIONS ===');
  if (installations.length === 0) {
    console.log('No GitHub App installations found.');
    console.log('You can still connect repos using direct URL (for public repos or with PAT).');
  } else {
    for (const inst of installations) {
      console.log(`- Installation ID: ${inst.installationId}`);
      console.log(`  Account: ${inst.accountLogin} (${inst.accountType})`);
      console.log(`  Org ID: ${inst.orgId}`);
      console.log(`  UUID: ${inst.id}`);
    }
  }

  // Get Weather Dashboard project
  const weatherProject = await db.select().from(projects).where(eq(projects.name, 'Weather Dashboard App'));
  if (weatherProject.length > 0) {
    const project = weatherProject[0];
    console.log('\n=== WEATHER DASHBOARD PROJECT ===');
    console.log(`ID: ${project.id}`);
    console.log(`Current Repo URL: ${project.githubRepoUrl || 'NOT SET'}`);
    console.log(`GitHub Installation ID: ${project.githubInstallationId || 'NOT SET'}`);
  }

  console.log('\n=== HOW TO CONNECT A REPO ===');
  console.log('Option 1: Direct URL (for public repos or if you have a PAT)');
  console.log('  Run: npx tsx --env-file=.env scripts/connect-repo.ts <repo-url>');
  console.log('  Example: npx tsx --env-file=.env scripts/connect-repo.ts https://github.com/canivel/weather-dashboard.git');
  console.log('');
  console.log('Option 2: Via GitHub App (for private repos with proper permissions)');
  console.log('  1. Install the GitHub App on your repo');
  console.log('  2. Use the UI to connect the repo to the project');

  process.exit(0);
}

checkGitHubSetup().catch(console.error);
