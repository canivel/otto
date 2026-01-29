/**
 * Check Claude credentials in the database
 */
import { getDb } from '../src/db/index.js';
import { claudeCredentials, organizations, projects } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { hasValidClaudeCredentials, getClaudeCredentials } from '../src/services/claudeAuthService.js';

async function checkCredentials() {
  const db = getDb();

  // Get all organizations
  const orgs = await db.select().from(organizations);
  console.log('\n=== ORGANIZATIONS ===');
  for (const org of orgs) {
    console.log(`- ${org.name} (${org.id})`);

    // Check credentials
    const hasValid = await hasValidClaudeCredentials(org.id);
    console.log(`  Has valid credentials: ${hasValid}`);

    if (hasValid) {
      const creds = await getClaudeCredentials(org.id);
      if (creds && typeof creds === 'object') {
        const credObj = creds as Record<string, unknown>;
        const oauth = credObj['claudeAiOauth'] as Record<string, unknown> | undefined;
        if (oauth) {
          console.log(`  Access token prefix: ${String(oauth['accessToken']).substring(0, 30)}...`);
          console.log(`  Expires at: ${oauth['expiresAt']}`);
        }
      }
    }
  }

  // Check all projects and their org association
  console.log('\n=== PROJECTS ===');
  const allProjects = await db.select().from(projects);
  for (const project of allProjects) {
    console.log(`- ${project.name}`);
    console.log(`  Project ID: ${project.id}`);
    console.log(`  Org ID: ${project.orgId}`);

    // Find org
    const org = orgs.find(o => o.id === project.orgId);
    console.log(`  Org Name: ${org?.name || 'NOT FOUND'}`);

    // Check credentials for this org
    const hasValid = await hasValidClaudeCredentials(project.orgId);
    console.log(`  Org has valid credentials: ${hasValid}`);
    console.log('');
  }

  // Check raw credentials table
  console.log('\n=== RAW CREDENTIALS TABLE ===');
  const allCreds = await db.select().from(claudeCredentials);
  console.log(`Total credentials: ${allCreds.length}`);
  for (const cred of allCreds) {
    console.log(`- Org: ${cred.orgId}`);
    console.log(`  Status: ${cred.status}`);
    console.log(`  Created: ${cred.createdAt}`);
    console.log(`  Last used: ${cred.lastUsedAt || 'never'}`);
    console.log(`  Encrypted credentials length: ${cred.encryptedCredentials?.length || 0}`);
  }

  process.exit(0);
}

checkCredentials().catch(console.error);
