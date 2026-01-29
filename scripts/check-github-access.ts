/**
 * Check which repositories the GitHub App has access to
 */
import { getInstallationByOrgId, listInstallationRepos } from '../src/services/githubService.js';
import { getDb } from '../src/db/index.js';
import { organizations } from '../src/db/schema/index.js';

async function checkGitHubAccess() {
  const db = getDb();

  // Get all orgs
  const orgs = await db.select().from(organizations);

  if (orgs.length === 0) {
    console.log('No organizations found');
    process.exit(1);
  }

  for (const org of orgs) {
    console.log(`\n=== Organization: ${org.name} (${org.id}) ===`);

    // Get GitHub installation for this org
    const installation = await getInstallationByOrgId(org.id);

    if (!installation) {
      console.log('  No GitHub App installation found for this org');
      continue;
    }

    console.log(`  GitHub Installation ID: ${installation.installationId}`);
    console.log(`  GitHub Account: ${installation.accountLogin} (${installation.accountType})`);

    try {
      // List accessible repos
      const repos = await listInstallationRepos(installation.installationId);

      console.log(`\n  Accessible Repositories (${repos.length}):`);
      if (repos.length === 0) {
        console.log('    (none - app has no repository access)');
      } else {
        for (const repo of repos) {
          console.log(`    - ${repo.fullName} ${repo.private ? '(private)' : '(public)'}`);
        }
      }

      // Check specifically for the weather dashboard repo
      const weatherRepo = repos.find(r =>
        r.fullName.toLowerCase().includes('weather-dashboard') ||
        r.name.toLowerCase().includes('weather-dashboard')
      );

      console.log('\n  Looking for weather-dashboard repo:');
      if (weatherRepo) {
        console.log(`    ✓ Found: ${weatherRepo.fullName}`);
      } else {
        console.log('    ✗ NOT FOUND - You need to grant the GitHub App access to this repository');
        console.log('    Go to: GitHub → Settings → Applications → Otto Agent → Configure');
        console.log('    Then add the otto-weather-dashboard-project-demo repository');
      }
    } catch (err) {
      console.error(`  Error listing repos: ${err}`);
    }
  }

  process.exit(0);
}

checkGitHubAccess().catch(console.error);
