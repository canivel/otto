/**
 * Story service
 * Handles story operations including listing, getting, and status updates
 */

import { eq, and, desc, inArray } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  stories,
  prds,
  auditLogs,
  type Story,
} from '../db/schema/index.js';
import { suggestPriority } from './storyPriorityService.js';

/**
 * Valid story statuses
 */
export type StoryStatus = 'open' | 'in_progress' | 'done' | 'blocked';

/**
 * Status filter type for listing
 */
export type StatusFilter = StoryStatus | StoryStatus[];

/**
 * Options for listing stories
 */
export interface ListStoriesOptions {
  projectId: string;
  status?: StatusFilter | undefined;
}

/**
 * Story with resolved dependency information
 */
export interface StoryWithDependencies extends Story {
  resolvedDependencies?: {
    storyId: string;
    title: string;
    status: StoryStatus;
  }[];
  blockedBy?: string[];
}

/**
 * Result of listing stories
 */
export interface ListStoriesResult {
  stories: StoryWithDependencies[];
  total: number;
}

/**
 * Data for updating a story
 */
export interface UpdateStoryData {
  status?: StoryStatus | undefined;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Log an audit event for story mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'story',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Get ALL PRD IDs for a project (supports multiple named PRDs)
 *
 * @param projectId - Project ID
 * @returns Array of PRD IDs, or empty array if no PRDs exist
 */
async function getProjectPrdIds(projectId: string): Promise<string[]> {
  const db = getDb();

  const result = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId));

  return result.map(r => r.id);
}

/**
 * Get the main (non-mini) PRD ID for a project, used for creating new stories
 *
 * @param projectId - Project ID
 * @returns Main PRD ID or null if no PRD exists
 */
async function getMainPrdId(projectId: string): Promise<string | null> {
  const db = getDb();

  const result = await db
    .select({ id: prds.id })
    .from(prds)
    .where(and(eq(prds.projectId, projectId), eq(prds.isMiniPrd, false)))
    .orderBy(desc(prds.version))
    .limit(1);

  // Fall back to any PRD if no main PRD exists
  if (!result[0]) {
    const fallback = await db
      .select({ id: prds.id })
      .from(prds)
      .where(eq(prds.projectId, projectId))
      .orderBy(desc(prds.version))
      .limit(1);
    return fallback[0]?.id ?? null;
  }

  return result[0].id;
}

/**
 * Resolve dependencies for stories
 * Adds resolved dependency info and identifies blocked dependencies
 *
 * @param storyList - List of stories to resolve dependencies for
 * @returns Stories with resolved dependency information
 */
function resolveDependencies(storyList: Story[]): StoryWithDependencies[] {
  // Create a map of storyId to story for quick lookup
  const storyMap = new Map<string, Story>();
  for (const story of storyList) {
    storyMap.set(story.storyId, story);
  }

  return storyList.map((story) => {
    const result: StoryWithDependencies = { ...story };

    if (story.dependsOn && story.dependsOn.length > 0) {
      result.resolvedDependencies = [];
      result.blockedBy = [];

      for (const depId of story.dependsOn) {
        const depStory = storyMap.get(depId);
        if (depStory) {
          result.resolvedDependencies.push({
            storyId: depStory.storyId,
            title: depStory.title,
            status: depStory.status as StoryStatus,
          });

          // Story is blocked if any dependency is not done
          if (depStory.status !== 'done') {
            result.blockedBy.push(depId);
          }
        }
      }

      // Clean up empty arrays
      if (result.blockedBy.length === 0) {
        delete result.blockedBy;
      }
    }

    return result;
  });
}

/**
 * List stories for a project with optional status filtering
 *
 * @param options - Listing options including projectId and status filter
 * @returns List of stories with resolved dependencies
 */
export async function listStories(
  options: ListStoriesOptions
): Promise<ListStoriesResult> {
  const db = getDb();
  const { projectId, status } = options;

  // Get ALL PRDs for the project (supports multiple named PRDs)
  const prdIds = await getProjectPrdIds(projectId);
  if (prdIds.length === 0) {
    return { stories: [], total: 0 };
  }

  // Build query across all PRDs
  let query = db.select().from(stories).where(inArray(stories.prdId, prdIds));

  // Apply status filter if provided
  if (status) {
    if (Array.isArray(status)) {
      query = db
        .select()
        .from(stories)
        .where(and(inArray(stories.prdId, prdIds), inArray(stories.status, status)));
    } else {
      query = db
        .select()
        .from(stories)
        .where(and(inArray(stories.prdId, prdIds), eq(stories.status, status)));
    }
  }

  const storyList = await query.orderBy(stories.storyId);

  // Resolve dependencies
  const storiesWithDeps = resolveDependencies(storyList);

  return {
    stories: storiesWithDeps,
    total: storiesWithDeps.length,
  };
}

/**
 * Get a single story by project and storyId
 *
 * @param projectId - Project ID
 * @param storyId - Story ID (e.g., "US-001")
 * @returns Story with resolved dependencies or null if not found
 */
export async function getStory(
  projectId: string,
  storyId: string
): Promise<StoryWithDependencies | null> {
  const db = getDb();

  // Get ALL PRDs for the project
  const prdIds = await getProjectPrdIds(projectId);
  if (prdIds.length === 0) {
    return null;
  }

  // Get the requested story from any PRD
  const result = await db
    .select()
    .from(stories)
    .where(and(inArray(stories.prdId, prdIds), eq(stories.storyId, storyId)))
    .limit(1);

  const story = result[0];
  if (!story) {
    return null;
  }

  // Get all stories across all PRDs for dependency resolution
  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  // Create a map of storyId to story for dependency resolution
  const storyMap = new Map<string, Story>();
  for (const s of allStories) {
    storyMap.set(s.storyId, s);
  }

  // Build result with resolved dependencies
  const storyWithDeps: StoryWithDependencies = { ...story };

  if (story.dependsOn && story.dependsOn.length > 0) {
    storyWithDeps.resolvedDependencies = [];
    storyWithDeps.blockedBy = [];

    for (const depId of story.dependsOn) {
      const depStory = storyMap.get(depId);
      if (depStory) {
        storyWithDeps.resolvedDependencies.push({
          storyId: depStory.storyId,
          title: depStory.title,
          status: depStory.status as StoryStatus,
        });

        if (depStory.status !== 'done') {
          storyWithDeps.blockedBy.push(depId);
        }
      }
    }

    if (storyWithDeps.blockedBy.length === 0) {
      delete storyWithDeps.blockedBy;
    }
  }

  return storyWithDeps;
}

/**
 * Generate next story ID for a project
 *
 * @param projectId - Project ID
 * @returns Next story ID (e.g., "US-003")
 */
async function generateNextStoryId(projectId: string): Promise<string> {
  const db = getDb();

  // Get ALL PRDs for the project to avoid ID collisions
  const prdIds = await getProjectPrdIds(projectId);
  if (prdIds.length === 0) {
    return 'US-001';
  }

  // Get all existing stories across all PRDs to find the highest number
  const existingStories = await db
    .select({ storyId: stories.storyId })
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  let maxNum = 0;
  for (const story of existingStories) {
    // Extract number from story ID (e.g., "US-003" -> 3)
    const match = story.storyId.match(/US-(\d+)/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxNum) {
        maxNum = num;
      }
    }
  }

  // Generate next ID
  const nextNum = maxNum + 1;
  return `US-${String(nextNum).padStart(3, '0')}`;
}

/**
 * Data for creating a story
 */
export interface CreateStoryData {
  title: string;
  description?: string | null;
  priority?: number;
}

/**
 * Create a new manual story
 *
 * @param projectId - Project ID
 * @param data - Story data
 * @param context - Audit context for logging
 * @returns Created story or null if project has no PRD
 */
export async function createStory(
  projectId: string,
  data: CreateStoryData,
  context: AuditContext
): Promise<StoryWithDependencies | null> {
  const db = getDb();

  // New manual stories go into the main (non-mini) PRD
  const prdId = await getMainPrdId(projectId);
  if (!prdId) {
    return null;
  }

  // Generate next story ID
  const storyId = await generateNextStoryId(projectId);

  // Auto-suggest priority if not provided
  // PM Agent analyzes content to determine appropriate priority
  const priority = data.priority ?? suggestPriority({
    title: data.title,
    description: data.description,
  });

  // Create the story
  const newStory = await db
    .insert(stories)
    .values({
      prdId,
      storyId,
      title: data.title,
      description: data.description || null,
      status: 'open',
      priority,
    })
    .returning();

  const story = newStory[0];
  if (!story) {
    return null;
  }

  // Log audit event
  await logAuditEvent(context, 'story.create', story.id, {
    storyId: story.storyId,
    title: story.title,
    isManual: true,
  });

  // Return story with dependency info (none for new stories)
  return {
    ...story,
    resolvedDependencies: [],
  };
}

/**
 * Validate story status value
 *
 * @param status - Status to validate
 * @returns true if valid, false otherwise
 */
export function isValidStatus(status: unknown): status is StoryStatus {
  return (
    typeof status === 'string' &&
    ['open', 'in_progress', 'done', 'blocked'].includes(status)
  );
}

/**
 * Update a story's status
 *
 * @param projectId - Project ID
 * @param storyId - Story ID (e.g., "US-001")
 * @param data - Update data
 * @param context - Audit context for logging
 * @returns Updated story or null if not found
 */
export async function updateStory(
  projectId: string,
  storyId: string,
  data: UpdateStoryData,
  context: AuditContext
): Promise<StoryWithDependencies | null> {
  const db = getDb();

  // Get ALL PRDs for the project (story could be in any PRD)
  const prdIds = await getProjectPrdIds(projectId);
  if (prdIds.length === 0) {
    return null;
  }

  // Get the existing story from any PRD
  const existing = await db
    .select()
    .from(stories)
    .where(and(inArray(stories.prdId, prdIds), eq(stories.storyId, storyId)))
    .limit(1);

  if (!existing[0]) {
    return null;
  }

  // Build update object
  const updateValues: Partial<Story> = {};

  if (data.status !== undefined) {
    updateValues.status = data.status;

    // Set completedAt when status changes to done
    if (data.status === 'done') {
      updateValues.completedAt = new Date();
    } else if (existing[0].status === 'done') {
      // Clear completedAt if status changes from done to something else
      updateValues.completedAt = null;
    }

    // Reset validation failures when unblocking a story (so it gets a fresh set of retries)
    if (existing[0].status === 'blocked' && data.status === 'open') {
      updateValues.validationFailures = 0;
    }
  }

  // Perform update using the story's actual PRD ID
  const updated = await db
    .update(stories)
    .set(updateValues)
    .where(and(eq(stories.prdId, existing[0].prdId), eq(stories.storyId, storyId)))
    .returning();

  const story = updated[0];
  if (!story) {
    return null;
  }

  // Log audit event
  await logAuditEvent(context, 'story.update', story.id, {
    storyId: story.storyId,
    previousStatus: existing[0].status,
    newStatus: data.status,
  });

  // Get all stories for dependency resolution
  const allStories = await db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdId));

  // Resolve dependencies
  const storyMap = new Map<string, Story>();
  for (const s of allStories) {
    storyMap.set(s.storyId, s);
  }

  const result: StoryWithDependencies = { ...story };

  if (story.dependsOn && story.dependsOn.length > 0) {
    result.resolvedDependencies = [];
    result.blockedBy = [];

    for (const depId of story.dependsOn) {
      const depStory = storyMap.get(depId);
      if (depStory) {
        result.resolvedDependencies.push({
          storyId: depStory.storyId,
          title: depStory.title,
          status: depStory.status as StoryStatus,
        });

        if (depStory.status !== 'done') {
          result.blockedBy.push(depId);
        }
      }
    }

    if (result.blockedBy.length === 0) {
      delete result.blockedBy;
    }
  }

  return result;
}

/**
 * Update a story's status by UUID
 * This is used by the run worker when completing a run
 *
 * @param storyUuid - Story UUID (database ID)
 * @param status - New status
 * @returns Updated story or null if not found
 */
export async function updateStoryStatusByUuid(
  storyUuid: string,
  status: StoryStatus
): Promise<Story | null> {
  const db = getDb();

  // Get the existing story
  const existing = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyUuid))
    .limit(1);

  if (!existing[0]) {
    return null;
  }

  // Build update object
  const updateValues: Partial<Story> = { status };

  // Set completedAt when status changes to done
  if (status === 'done') {
    updateValues.completedAt = new Date();
  } else if (existing[0].status === 'done') {
    // Clear completedAt if status changes from done to something else
    updateValues.completedAt = null;
  }

  // Perform update
  const updated = await db
    .update(stories)
    .set(updateValues)
    .where(eq(stories.id, storyUuid))
    .returning();

  return updated[0] ?? null;
}
