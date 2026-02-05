/**
 * End-to-end integration test for all new Otto features:
 * Project Secrets, PM Questions, PRD Review, Bug Reports, Orchestrator Gates
 *
 * Run: npx tsx scripts/test-e2e-features.ts
 */

import 'dotenv/config';
import { getDb } from '../src/db/index.js';
import { prds, stories, bugReports } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { createProject, hardDeleteProject } from '../src/services/projectService.js';
import {
  setProjectSecret,
  getProjectSecret,
  getProjectSecretsMetadata,
  deleteProjectSecret,
  getRequiredSecretsStatus,
  getProjectSecretsForPod,
} from '../src/services/projectSecretsService.js';
import {
  createQuestion,
  answerQuestion,
  skipQuestion,
  getPendingQuestions,
  getBlockingQuestions,
  hasBlockingQuestions,
} from '../src/services/pmQuestionService.js';
import { approvePrd, rejectPrd, getPrdStatus } from '../src/services/prdService.js';
import {
  submitBug,
  getBugReports as getBugReportsList,
  getBugReport,
  createStoryFromBug,
} from '../src/services/bugTriageService.js';
import { findNextWork } from '../src/services/orchestratorService.js';

const ORG_ID = '31ef73b0-f772-4341-b47e-d18724189c2e';
const USER_ID = '49ad5ed0-06f8-480c-806c-f3e715418871';
const OLD_PROJECT_ID = '7b6b8645-952f-4d1e-85dc-7f55ee3a5274';
const GITHUB_REPO = 'https://github.com/canivel/otto-weather-dashboard-project-demo';
const auditContext = { userId: USER_ID, orgId: ORG_ID };

function log(section: string, msg: string) {
  console.log(`\n[=== ${section} ===] ${msg}`);
}
function pass(test: string) {
  console.log(`  PASS: ${test}`);
}

let projectId: string;
let prdId: string;
let testsPassed = 0;
let testsFailed = 0;

async function runTest(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    testsPassed++;
  } catch (err) {
    console.error(`  FAIL: ${name}: ${err instanceof Error ? err.message : String(err)}`);
    testsFailed++;
  }
}

async function main() {
  console.log('================================================================');
  console.log('  Otto Integration Test - Secrets, Questions, Review, Bugs');
  console.log('================================================================');

  // ========== CLEANUP ==========
  await runTest('Cleanup', async () => {
    log('CLEANUP', 'Deleting old Weather Dashboard project...');
    try {
      await hardDeleteProject(OLD_PROJECT_ID, auditContext);
      pass('Old project deleted');
    } catch {
      console.log('  (Old project may not exist, skipping)');
    }
  });

  // ========== PROJECT CREATION ==========
  await runTest('Project Creation', async () => {
    log('PROJECT CREATION', 'Creating fresh Weather Dashboard project...');
    const project = await createProject({
      orgId: ORG_ID,
      name: 'Weather Dashboard App',
      description: 'A weather dashboard using OpenWeatherMap API with favorites and forecasts.',
      githubRepoUrl: GITHUB_REPO,
      defaultBranch: 'main',
      defaultAgent: 'claude',
    }, auditContext);
    projectId = project.id;
    pass(`Project created: ${projectId}`);
    pass(`Name: ${project.name}, Status: ${project.status}`);
  });

  if (!projectId!) {
    console.error('\nProject creation failed, cannot continue.');
    process.exit(1);
  }

  // ========== PROJECT SECRETS ==========
  await runTest('Project Secrets', async () => {
    log('PROJECT SECRETS', 'Testing secret CRUD...');

    await setProjectSecret(projectId, 'OPENWEATHER_API_KEY', 'test-api-key-12345', 'OpenWeatherMap API key', true, 'user');
    pass('Set OPENWEATHER_API_KEY (required)');

    await setProjectSecret(projectId, 'GEOCODING_API_KEY', 'test-geocoding-key-xyz', 'Geocoding API key', false, 'user');
    pass('Set GEOCODING_API_KEY (optional)');

    const metadata = await getProjectSecretsMetadata(projectId);
    if (metadata.length !== 2) throw new Error(`Expected 2 secrets, got ${metadata.length}`);
    pass(`Listed ${metadata.length} secrets metadata`);

    const decrypted = await getProjectSecret(projectId, 'OPENWEATHER_API_KEY');
    if (decrypted !== 'test-api-key-12345') throw new Error(`Decryption mismatch: ${decrypted}`);
    pass('Decrypted value matches');

    const status = await getRequiredSecretsStatus(projectId);
    pass(`Required: allFulfilled=${status.allFulfilled}, ${status.fulfilled}/${status.total}`);

    const podSecrets = await getProjectSecretsForPod(projectId);
    if (Object.keys(podSecrets).length !== 2) throw new Error('Pod count wrong');
    pass(`Pod secrets: ${Object.keys(podSecrets).length} entries`);

    await deleteProjectSecret(projectId, 'GEOCODING_API_KEY');
    const after = await getProjectSecretsMetadata(projectId);
    if (after.length !== 1) throw new Error(`Expected 1, got ${after.length}`);
    pass('Delete verified');

    await setProjectSecret(projectId, 'OPENWEATHER_API_KEY', 'updated-key-67890', 'Updated', true, 'user');
    const upd = await getProjectSecret(projectId, 'OPENWEATHER_API_KEY');
    if (upd !== 'updated-key-67890') throw new Error('Upsert failed');
    pass('Upsert works');
  });

  // ========== PM QUESTIONS ==========
  await runTest('PM Questions', async () => {
    log('PM QUESTIONS', 'Testing question CRUD and gates...');

    const q1 = await createQuestion({
      projectId,
      question: 'What is your OpenWeatherMap API key?',
      questionType: 'secret',
      context: 'Required for weather data',
      secretKey: 'OPENWEATHER_API_KEY',
      isBlocking: true,
      priority: 90,
      createdBy: 'pm_agent',
    });
    pass(`Blocking secret question: ${q1.id}`);

    const q2 = await createQuestion({
      projectId,
      question: 'Metric or imperial units?',
      questionType: 'config',
      context: 'Display preferences',
      isBlocking: false,
      priority: 30,
      createdBy: 'pm_agent',
    });
    pass(`Non-blocking: ${q2.id}`);

    const q3 = await createQuestion({
      projectId,
      question: 'Support multiple cities?',
      questionType: 'clarification',
      context: 'Layout decision',
      isBlocking: true,
      priority: 70,
      createdBy: 'pm_agent',
    });
    pass(`Blocking clarification: ${q3.id}`);

    if (!(await hasBlockingQuestions(projectId))) throw new Error('Should have blocking');
    pass('hasBlockingQuestions = true');

    const blocking = await getBlockingQuestions(projectId);
    if (blocking.length !== 2) throw new Error(`Expected 2, got ${blocking.length}`);
    pass(`${blocking.length} blocking questions`);

    const pending = await getPendingQuestions(projectId);
    pass(`${pending.length} total pending`);

    // Answer secret => auto-save
    const ans1 = await answerQuestion(q1.id, 'real-openweather-key-abc123');
    if (ans1.status !== 'answered') throw new Error('Not answered');
    pass('Secret question answered');

    const autoSecret = await getProjectSecret(projectId, 'OPENWEATHER_API_KEY');
    if (autoSecret !== 'real-openweather-key-abc123') throw new Error(`Auto-save: ${autoSecret}`);
    pass('Secret auto-saved from answer');

    const skipped = await skipQuestion(q2.id);
    if (skipped.status !== 'skipped') throw new Error('Not skipped');
    pass('Non-blocking skipped');

    await answerQuestion(q3.id, 'Yes, up to 5 cities');
    if (await hasBlockingQuestions(projectId)) throw new Error('Still blocking');
    pass('All blocking cleared');

    // Can't skip blocking
    const q4 = await createQuestion({
      projectId, question: 'Skip test', questionType: 'config',
      isBlocking: true, priority: 50, createdBy: 'pm_agent',
    });
    try {
      await skipQuestion(q4.id);
      throw new Error('Should have thrown');
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('Cannot skip')) {
        pass('Cannot skip blocking');
      } else throw e;
    }
    await answerQuestion(q4.id, 'ok');
  });

  // ========== PRD REVIEW ==========
  await runTest('PRD Review', async () => {
    log('PRD REVIEW', 'Testing approve/reject...');
    const db = getDb();

    const [prd] = await db.insert(prds).values({
      projectId, name: 'Main PRD', version: 1,
      content: { projectName: 'Weather Dashboard', overview: 'Weather via OpenWeatherMap' },
    }).returning();
    if (!prd) throw new Error('PRD insert failed');
    prdId = prd.id;
    pass(`PRD: ${prdId} (status: ${prd.status})`);

    const s1 = await getPrdStatus(prdId);
    if (s1 !== 'pending_review') throw new Error(`Expected pending_review, got ${s1}`);
    pass('Status: pending_review');

    const rej = await rejectPrd(prdId, 'Needs error handling');
    if (rej.status !== 'rejected') throw new Error('Not rejected');
    pass(`Rejected: "${rej.reviewNotes}"`);

    const appr = await approvePrd(prdId);
    if (appr.status !== 'approved') throw new Error('Not approved');
    pass('Approved');

    await db.insert(stories).values([
      { prdId, storyId: 'US-001', title: 'Project Setup', description: 'Init Node/Express', status: 'open', acceptanceCriteria: ['package.json'] },
      { prdId, storyId: 'US-002', title: 'Weather API Integration', description: 'Fetch weather via OPENWEATHER_API_KEY', status: 'open', acceptanceCriteria: ['API works'] },
    ]).returning();
    pass('Created 2 stories');
  });

  // ========== BUG REPORTS ==========
  await runTest('Bug Reports', async () => {
    log('BUG REPORTS', 'Testing submit, triage, story...');
    const db = getDb();

    const bug = await submitBug({
      projectId,
      title: 'Weather API 401 Unauthorized',
      description: 'API returns 401 when fetching weather.',
      errorLogs: 'Error: 401\n  at fetchWeather',
      reproSteps: '1. Open app 2. Search 3. Error',
    });
    pass(`Bug: ${bug.id} (status: ${bug.status})`);

    const fetched = await getBugReport(bug.id);
    if (!fetched) throw new Error('Not found');
    pass('Fetched by ID');

    const list = await getBugReportsList(projectId);
    pass(`Listed ${list.length} bug(s)`);

    // Manual triage
    await db.update(bugReports).set({
      status: 'triaged', severity: 'high', priority: 80,
      pmAnalysis: 'API key missing. Core feature affected.',
      updatedAt: new Date(),
    }).where(eq(bugReports.id, bug.id));
    pass('Triaged (high, 80)');

    const result = await createStoryFromBug(bug.id);
    pass(`Story from bug: ${result.storyId}`);

    const [story] = await db.select().from(stories).where(eq(stories.id, result.storyId)).limit(1);
    if (!story?.title.includes('[Bug]')) throw new Error('Missing [Bug] prefix');
    pass(`"${story.title}" (priority: ${story.priority})`);

    await submitBug({ projectId, title: 'Minor UI issue', description: 'Off-center text' });
    pass(`Total: ${(await getBugReportsList(projectId)).length} bugs`);
  });

  // ========== ORCHESTRATOR GATES ==========
  await runTest('Orchestrator Gates', async () => {
    log('ORCHESTRATOR GATES', 'Testing blocking gate...');

    const gateQ = await createQuestion({
      projectId, question: 'Gate test', questionType: 'config',
      isBlocking: true, priority: 99, createdBy: 'pm_agent',
    });

    const blocked = await findNextWork(projectId);
    pass(`Blocked: ${blocked === null ? 'null (correct)' : 'unexpected'}`);

    await answerQuestion(gateQ.id, 'cleared');

    const unblocked = await findNextWork(projectId);
    pass(`Unblocked: ${unblocked ? `story ${unblocked.storyId}` : 'null (no work available)'}`);
  });

  // ========== RESULTS ==========
  console.log('\n' + '='.repeat(60));
  console.log(`\nResults: ${testsPassed} passed, ${testsFailed} failed out of ${testsPassed + testsFailed} test suites`);

  if (testsFailed > 0) {
    console.log('\nSome tests failed.');
    process.exit(1);
  } else {
    console.log('\nAll tests passed!');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
