/**
 * Monitor project story execution progress
 *
 * Run: npx tsx scripts/monitor-project.ts
 */

import 'dotenv/config';
import { getDb } from '../src/db/index.js';
import { stories, prds, projectSecrets, pmQuestions, bugReports } from '../src/db/schema/index.js';
import { eq, sql } from 'drizzle-orm';

const PROJECT_ID = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249';

async function main() {
  const db = getDb();

  // Stories
  const allStories = await db.select({
    storyId: stories.storyId,
    title: stories.title,
    status: stories.status,
  }).from(stories)
    .innerJoin(prds, eq(stories.prdId, prds.id))
    .where(eq(prds.projectId, PROJECT_ID))
    .orderBy(stories.storyId);

  const done = allStories.filter(s => s.status === 'done').length;
  const inProgress = allStories.filter(s => s.status === 'in_progress').length;
  const open = allStories.filter(s => s.status === 'open').length;
  const failed = allStories.filter(s => s.status === 'failed').length;

  console.log('================================================================');
  console.log(`  Weather Dashboard - Progress Report`);
  console.log('================================================================');
  console.log(`  Total: ${allStories.length} | Done: ${done} | In Progress: ${inProgress} | Open: ${open} | Failed: ${failed}`);
  console.log(`  Progress: ${Math.round((done / allStories.length) * 100)}%`);
  console.log('');

  for (const s of allStories) {
    const icon = s.status === 'done' ? '[DONE]' : s.status === 'in_progress' ? '[WORK]' : s.status === 'failed' ? '[FAIL]' : '[    ]';
    console.log(`  ${icon} ${s.storyId} - ${s.title}`);
  }

  // Secrets
  const secrets = await db.select({ key: projectSecrets.key, isRequired: projectSecrets.isRequired })
    .from(projectSecrets)
    .where(eq(projectSecrets.projectId, PROJECT_ID));
  console.log(`\n  Secrets: ${secrets.length} configured (${secrets.filter(s => s.isRequired).length} required)`);

  // Questions
  const questions = await db.select({
    status: pmQuestions.status,
    count: sql<number>`count(*)`,
  }).from(pmQuestions)
    .where(eq(pmQuestions.projectId, PROJECT_ID))
    .groupBy(pmQuestions.status);
  console.log(`  Questions: ${questions.map(q => `${q.status}: ${q.count}`).join(', ')}`);

  // Bugs
  const bugs = await db.select({
    status: bugReports.status,
    count: sql<number>`count(*)`,
  }).from(bugReports)
    .where(eq(bugReports.projectId, PROJECT_ID))
    .groupBy(bugReports.status);
  if (bugs.length > 0) {
    console.log(`  Bugs: ${bugs.map(b => `${b.status}: ${b.count}`).join(', ')}`);
  }

  console.log('================================================================');
  process.exit(0);
}

main().catch(err => { console.error(err); process.exit(1); });
