/**
 * Story Priority Service
 *
 * Manages story priorities for the autonomous orchestration system.
 * PM agents can reprioritize stories based on analysis.
 */

import { eq, desc, and, ne } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { stories, prds, type Story } from '../db/schema/index.js';
import { logHealthEvent } from './healthMonitorService.js';
import { logger } from '../utils/logger.js';

/**
 * Priority levels with semantic meaning
 */
export const PRIORITY = {
  /** Blockers, security issues, production bugs */
  CRITICAL: 100,
  /** Key features, customer-facing bugs */
  HIGH: 75,
  /** Default priority for new stories */
  NORMAL: 50,
  /** Nice-to-haves, tech debt */
  LOW: 25,
  /** Future consideration */
  BACKLOG: 0,
} as const;

export type PriorityLevel = (typeof PRIORITY)[keyof typeof PRIORITY];

/**
 * Update a story's priority
 */
export async function updateStoryPriority(
  storyId: string,
  priority: number,
  reason?: string
): Promise<Story> {
  const db = getDb();

  // Get the current story to log the change
  const existing = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  const story = existing[0];
  if (!story) {
    throw new Error(`Story not found: ${storyId}`);
  }

  const oldPriority = story.priority ?? 50;

  // Update the priority
  const updateResult = await db
    .update(stories)
    .set({ priority })
    .where(eq(stories.id, storyId))
    .returning();

  const updated = updateResult[0];
  if (!updated) {
    throw new Error('Failed to update story priority');
  }

  // Log the priority change
  await logHealthEvent('priority_changed', {
    storyId,
    oldPriority,
    newPriority: priority,
    reason,
  });

  logger.info('[StoryPriority] Priority updated', {
    storyId: story.storyId,
    oldPriority,
    newPriority: priority,
    reason,
  });

  return updated;
}

/**
 * Mark a story as critical (highest priority)
 */
export async function markAsCritical(
  storyId: string,
  reason: string
): Promise<Story> {
  return updateStoryPriority(storyId, PRIORITY.CRITICAL, reason);
}

/**
 * Mark a story as urgent (high priority)
 */
export async function markAsUrgent(
  storyId: string,
  reason: string
): Promise<Story> {
  return updateStoryPriority(storyId, PRIORITY.HIGH, reason);
}

/**
 * Move a story to backlog (lowest priority)
 */
export async function moveToBacklog(
  storyId: string,
  reason?: string
): Promise<Story> {
  return updateStoryPriority(storyId, PRIORITY.BACKLOG, reason);
}

/**
 * Get stories for a project ordered by priority
 */
export async function getPrioritizedStories(
  projectId: string,
  options: {
    includeCompleted?: boolean;
    includeBlocked?: boolean;
  } = {}
): Promise<Story[]> {
  const db = getDb();
  const { includeCompleted = false, includeBlocked = false } = options;

  // Get the current PRD for the project
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  const prdId = prdResult[0]?.id;
  if (!prdId) {
    return [];
  }

  // Build conditions
  const conditions = [eq(stories.prdId, prdId)];

  if (!includeCompleted) {
    conditions.push(ne(stories.status, 'done'));
  }
  if (!includeBlocked) {
    conditions.push(ne(stories.status, 'blocked'));
  }

  // Get stories ordered by priority DESC, then storyId ASC
  return db
    .select()
    .from(stories)
    .where(and(...conditions))
    .orderBy(desc(stories.priority), stories.storyId);
}

/**
 * Get the next highest priority story that is ready to work on
 * (all dependencies are met)
 */
export async function getNextReadyStory(
  projectId: string
): Promise<Story | null> {
  const db = getDb();

  // Get the current PRD
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  const prdId = prdResult[0]?.id;
  if (!prdId) {
    return null;
  }

  // Get all stories for dependency checking
  const allStories = await db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdId))
    .orderBy(desc(stories.priority), stories.storyId);

  // Create a map for dependency checking
  const storyStatusMap = new Map<string, string>();
  for (const story of allStories) {
    storyStatusMap.set(story.storyId, story.status);
  }

  // Find the first story that is ready
  for (const story of allStories) {
    // Skip completed or blocked stories
    if (story.status === 'done' || story.status === 'blocked') {
      continue;
    }

    // Check dependencies
    const deps = story.dependsOn ?? [];
    const allDepsDone = deps.every((depId) => storyStatusMap.get(depId) === 'done');

    if (allDepsDone) {
      return story;
    }
  }

  return null;
}

/**
 * Bulk update priorities based on PM analysis
 */
export async function bulkUpdatePriorities(
  updates: Array<{ storyId: string; priority: number; reason?: string }>
): Promise<Story[]> {
  const results: Story[] = [];

  for (const update of updates) {
    const story = await updateStoryPriority(
      update.storyId,
      update.priority,
      update.reason
    );
    results.push(story);
  }

  return results;
}

/**
 * Get priority distribution for a project
 */
export async function getPriorityDistribution(
  projectId: string
): Promise<Map<number, number>> {
  const db = getDb();

  // Get the current PRD
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  const prdId = prdResult[0]?.id;
  if (!prdId) {
    return new Map();
  }

  // Get all stories
  const allStories = await db
    .select({ priority: stories.priority })
    .from(stories)
    .where(eq(stories.prdId, prdId));

  // Count by priority
  const distribution = new Map<number, number>();
  for (const story of allStories) {
    const priority = story.priority ?? 50;
    distribution.set(priority, (distribution.get(priority) ?? 0) + 1);
  }

  return distribution;
}

/**
 * Suggest priority adjustments based on story content and dependencies
 */
export function suggestPriority(story: {
  title: string;
  description?: string | null;
  dependsOn?: string[] | null;
  acceptanceCriteria?: string[] | null;
}): number {
  const text = `${story.title} ${story.description ?? ''}`.toLowerCase();

  // Critical indicators
  if (
    text.includes('security') ||
    text.includes('vulnerability') ||
    text.includes('critical') ||
    text.includes('production bug') ||
    text.includes('hotfix')
  ) {
    return PRIORITY.CRITICAL;
  }

  // High priority indicators
  if (
    text.includes('bug') ||
    text.includes('fix') ||
    text.includes('broken') ||
    text.includes('error') ||
    text.includes('customer') ||
    text.includes('urgent')
  ) {
    return PRIORITY.HIGH;
  }

  // Low priority indicators
  if (
    text.includes('refactor') ||
    text.includes('cleanup') ||
    text.includes('tech debt') ||
    text.includes('nice to have') ||
    text.includes('enhancement')
  ) {
    return PRIORITY.LOW;
  }

  // Stories with many dependencies should be lower priority
  // (can't start until deps are done anyway)
  const depCount = story.dependsOn?.length ?? 0;
  if (depCount > 3) {
    return PRIORITY.LOW;
  }

  return PRIORITY.NORMAL;
}

/**
 * Auto-prioritize all stories in a project based on content analysis
 */
export async function autoPrioritizeProject(
  projectId: string
): Promise<Story[]> {
  const db = getDb();

  // Get the current PRD
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  const prdId = prdResult[0]?.id;
  if (!prdId) {
    return [];
  }

  // Get all non-done stories
  const storiesToPrioritize = await db
    .select()
    .from(stories)
    .where(and(eq(stories.prdId, prdId), ne(stories.status, 'done')));

  const updates: Array<{ storyId: string; priority: number; reason: string }> = [];

  for (const story of storiesToPrioritize) {
    const suggestedPriority = suggestPriority(story);
    const currentPriority = story.priority ?? 50;

    // Only update if different
    if (suggestedPriority !== currentPriority) {
      updates.push({
        storyId: story.id,
        priority: suggestedPriority,
        reason: 'Auto-prioritized based on content analysis',
      });
    }
  }

  return bulkUpdatePriorities(updates);
}
