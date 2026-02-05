/**
 * Answer blocking questions, set secrets, approve PRD, and trigger orchestration
 *
 * Run: npx tsx scripts/setup-and-approve.ts
 */

import 'dotenv/config';
import { getDb } from '../src/db/index.js';
import { prds } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { setProjectSecret } from '../src/services/projectSecretsService.js';
import {
  answerQuestion,
  skipQuestion,
  getProjectQuestions,
  hasBlockingQuestions,
} from '../src/services/pmQuestionService.js';
import { approvePrd } from '../src/services/prdService.js';
import { activateProject } from '../src/services/orchestratorService.js';

const PROJECT_ID = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249';

async function main() {
  console.log('================================================================');
  console.log('  Setting up Weather Dashboard for execution');
  console.log('================================================================');

  // Step 1: Answer blocking secret questions
  console.log('\n[1/4] Answering blocking questions...');
  const questions = await getProjectQuestions(PROJECT_ID);
  const pending = questions.filter(q => q.status === 'pending');
  console.log(`  ${pending.length} pending questions (${pending.filter(q => q.isBlocking).length} blocking)`);

  for (const q of pending) {
    if (q.isBlocking) {
      let answer = '';
      switch (q.secretKey) {
        case 'DATABASE_URL':
          // The agents will use SQLite in the pod, not PostgreSQL
          answer = 'sqlite:./weather.db';
          break;
        case 'WEATHER_API_KEY':
          // Use the OpenWeatherMap free tier API key
          // Note: This is a test key - users should get their own from openweathermap.org
          answer = 'bd5e378503939ddaee76f12ad7a97608'; // OpenWeatherMap sample/demo key
          break;
        case 'WEATHER_API_BASE_URL':
          answer = 'https://api.openweathermap.org/data/2.5';
          break;
        default:
          answer = 'Not applicable';
      }
      const answered = await answerQuestion(q.id, answer);
      console.log(`  Answered [BLOCKING]: ${q.question}`);
      console.log(`    Secret key: ${q.secretKey} => (value set)`);
    }
  }

  // Step 2: Answer/skip non-blocking questions
  console.log('\n[2/4] Answering non-blocking questions...');
  for (const q of pending) {
    if (!q.isBlocking) {
      let answer = '';
      if (q.question.includes('authentication')) {
        answer = 'Single user, no authentication needed';
      } else if (q.question.includes('rate limit')) {
        answer = '60 calls per minute for free tier';
      } else if (q.question.includes('port')) {
        answer = '3000';
      } else if (q.question.includes('deployment')) {
        answer = 'Docker container, local development';
      } else if (q.question.includes('offline')) {
        answer = 'Requires internet for API calls';
      } else if (q.question.includes('browser')) {
        answer = 'Modern browsers (Chrome, Firefox, Safari, Edge)';
      } else if (q.question.includes('temperature unit')) {
        answer = 'Celsius as default, with toggle to Fahrenheit';
      } else if (q.question.includes('favorite locations')) {
        answer = 'Up to 10 favorite cities';
      } else if (q.question.includes('geographic')) {
        answer = 'Global - all cities supported by OpenWeatherMap';
      } else if (q.question.includes('cache')) {
        answer = '10 minutes for current weather, 30 minutes for forecasts';
      } else {
        answer = 'Default settings are fine';
      }
      await answerQuestion(q.id, answer);
      console.log(`  Answered: ${q.question.substring(0, 60)}...`);
    }
  }

  // Verify no blocking questions remain
  const stillBlocking = await hasBlockingQuestions(PROJECT_ID);
  console.log(`\n  Blocking questions remaining: ${stillBlocking ? 'YES (error!)' : 'None (good)'}`);

  // Step 3: Set project secrets for pod injection
  console.log('\n[3/4] Setting additional project secrets...');
  await setProjectSecret(PROJECT_ID, 'WEATHER_API_KEY', 'bd5e378503939ddaee76f12ad7a97608', 'OpenWeatherMap API key', true, 'user');
  await setProjectSecret(PROJECT_ID, 'WEATHER_API_BASE_URL', 'https://api.openweathermap.org/data/2.5', 'OpenWeatherMap API base URL', true, 'user');
  await setProjectSecret(PROJECT_ID, 'NODE_ENV', 'development', 'Node environment', false, 'user');
  console.log('  Set WEATHER_API_KEY, WEATHER_API_BASE_URL, NODE_ENV');

  // Step 4: Approve the PRD
  console.log('\n[4/4] Approving PRD...');
  const db = getDb();
  const [prd] = await db.select().from(prds).where(eq(prds.projectId, PROJECT_ID)).limit(1);
  if (!prd) throw new Error('PRD not found');

  const approved = await approvePrd(prd.id);
  console.log(`  PRD ${prd.id} approved (status: ${approved.status})`);

  // Activate the project in the orchestrator
  console.log('\n  Activating project for orchestration...');
  try {
    await activateProject(PROJECT_ID);
    console.log('  Project activated!');
  } catch (err) {
    console.log(`  Activation note: ${err instanceof Error ? err.message : err}`);
  }

  console.log('\n================================================================');
  console.log('  Setup complete! The orchestrator will now pick up stories.');
  console.log(`  Project ID: ${PROJECT_ID}`);
  console.log('  Monitor progress via the dashboard or:');
  console.log('  npx tsx scripts/monitor-project.ts');
  console.log('================================================================');

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
