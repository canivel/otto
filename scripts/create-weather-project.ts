/**
 * Create a fresh Weather Dashboard project and trigger PRD generation
 * This mimics what the API route does when a project is created.
 *
 * Run: npx tsx scripts/create-weather-project.ts
 */

import 'dotenv/config';
import { createProject } from '../src/services/projectService.js';
import {
  createOrUpdatePrd,
  type PrdContent,
} from '../src/services/prdService.js';
import {
  generatePrd,
  isLlmConfigured,
  type GeneratePrdOptions,
} from '../src/services/llmService.js';
import { setProjectSecret } from '../src/services/projectSecretsService.js';

const ORG_ID = '31ef73b0-f772-4341-b47e-d18724189c2e';
const USER_ID = '49ad5ed0-06f8-480c-806c-f3e715418871';
const GITHUB_REPO = 'https://github.com/canivel/otto-weather-dashboard-project-demo';

async function main() {
  console.log('================================================================');
  console.log('  Creating Weather Dashboard Project with PRD Generation');
  console.log('================================================================');

  // Step 1: Create the project
  console.log('\n[1/4] Creating project...');
  const project = await createProject({
    orgId: ORG_ID,
    name: 'Weather Dashboard App',
    description: 'A full-featured weather dashboard that shows current weather conditions, 5-day forecasts, hourly forecasts, and allows users to save favorite cities. Uses the OpenWeatherMap API for weather data and a geocoding API for city search. Built with Node.js/Express backend and vanilla HTML/CSS/JS frontend.',
    githubRepoUrl: GITHUB_REPO,
    defaultBranch: 'main',
    defaultAgent: 'claude',
  }, { userId: USER_ID, orgId: ORG_ID });

  console.log(`  Project ID: ${project.id}`);
  console.log(`  Name: ${project.name}`);
  console.log(`  Status: ${project.status}`);

  // Step 2: Set the OpenWeatherMap API key
  console.log('\n[2/4] Setting project secrets...');
  // Use a free-tier OpenWeatherMap API key for testing
  // Users should replace this with their own key
  await setProjectSecret(
    project.id,
    'OPENWEATHER_API_KEY',
    'your-openweathermap-api-key-here',
    'OpenWeatherMap API key for weather data (get one free at openweathermap.org/api)',
    true,
    'user'
  );
  console.log('  Set OPENWEATHER_API_KEY (required, placeholder value)');

  // Step 3: Check Claude CLI availability
  console.log('\n[3/4] Checking Claude CLI...');
  const llmAvailable = await isLlmConfigured();
  console.log(`  Claude CLI available: ${llmAvailable}`);

  if (!llmAvailable) {
    console.log('  Claude CLI not available - skipping PRD generation.');
    console.log('  The project is created. You can generate the PRD from the dashboard.');
    console.log(`\n  Project ID: ${project.id}`);
    process.exit(0);
  }

  // Step 4: Trigger PRD generation
  console.log('\n[4/4] Generating PRD via Claude...');
  console.log('  This may take 1-2 minutes...');

  const prdOptions: GeneratePrdOptions = {
    projectName: project.name,
    projectId: project.id,
    orgId: ORG_ID,
    onLog: (message, type) => {
      const prefix = type === 'error' ? 'ERROR' : type === 'milestone' ? '>>>' : '  ';
      console.log(`  ${prefix} ${message}`);
    },
  };

  if (project.description) prdOptions.description = project.description;
  if (project.githubRepoUrl) prdOptions.githubRepoUrl = project.githubRepoUrl;

  try {
    const prdResult = await generatePrd(prdOptions);
    console.log('\n  PRD generated successfully!');

    // Save PRD and create stories
    const prd = await createOrUpdatePrd(
      project.id,
      prdResult as unknown as PrdContent,
      { userId: USER_ID, orgId: ORG_ID }
    );

    console.log(`  PRD ID: ${prd.id}`);
    console.log(`  PRD Name: ${prd.name}`);
    console.log(`  PRD Status: ${prd.status}`);
    console.log(`  PRD Version: ${prd.version}`);

    console.log('\n================================================================');
    console.log('  Project setup complete!');
    console.log(`  Project ID: ${project.id}`);
    console.log('');
    console.log('  Next steps:');
    console.log('  1. Open the dashboard and review the PRD');
    console.log('  2. Answer any PM questions that were generated');
    console.log('  3. Set a real OPENWEATHER_API_KEY in Settings');
    console.log('  4. Approve the PRD to start execution');
    console.log('================================================================');
  } catch (err) {
    console.error('\n  PRD generation failed:', err instanceof Error ? err.message : err);
    console.log(`\n  Project ID: ${project.id}`);
    console.log('  You can retry PRD generation from the dashboard.');
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
