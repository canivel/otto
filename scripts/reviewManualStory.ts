/**
 * Manual script to trigger PM Agent review of a manual story
 * Usage: tsx scripts/reviewManualStory.ts <projectId> <storyId>
 */

import { getDb } from '../src/db/index.js';
import { stories, prds } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function reviewManualStory(projectId: string, storyIdPattern?: string) {
  const db = getDb();

  // Get the current PRD for the project
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(prds.version)
    .limit(1);

  if (!prdResult[0]) {
    console.log('No PRD found for project');
    return;
  }

  // Get stories for this project
  const allStories = await db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdResult[0].id));

  console.log(`Found ${allStories.length} stories in project`);

  // Find the most recent story (likely the manual one)
  const sortedStories = allStories.sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );

  console.log('\nMost recent stories:');
  for (let i = 0; i < Math.min(5, sortedStories.length); i++) {
    const story = sortedStories[i];
    console.log(`  ${story.storyId}: ${story.title}`);
    console.log(`    Created: ${story.createdAt.toISOString()}`);
    console.log(`    Status: ${story.status}`);
    console.log(`    Priority: ${story.priority}`);
  }
}

const projectId = process.argv[2];
if (!projectId) {
  console.log('Usage: tsx scripts/reviewManualStory.ts <projectId>');
  process.exit(1);
}

reviewManualStory(projectId).catch(console.error);
