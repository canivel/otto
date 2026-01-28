/**
 * Feature Request Service
 * Handles CRUD operations for feature requests and issue management
 */

import { eq, and, desc, count, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  featureRequests,
  stories,
  auditLogs,
  type FeatureRequest,
  type NewFeatureRequest,
} from '../db/schema/index.js';

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Feature request filter options
 */
export interface FeatureRequestFilters {
  status?: FeatureRequest['status'] | FeatureRequest['status'][];
  source?: FeatureRequest['source'];
  labels?: string[];
}

/**
 * Feature request list options
 */
export interface ListFeatureRequestsOptions {
  limit?: number;
  offset?: number;
  filters?: FeatureRequestFilters;
  orderBy?: 'createdAt' | 'priority' | 'updatedAt';
  orderDir?: 'asc' | 'desc';
}

/**
 * Result of listing feature requests
 */
export interface ListFeatureRequestsResult {
  featureRequests: FeatureRequest[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating a feature request from UI
 */
export interface CreateFeatureRequestData {
  projectId: string;
  title: string;
  description?: string | undefined;
  labels?: string[] | undefined;
  priority?: number | undefined;
  submittedBy?: string | undefined;
}

/**
 * Data for creating a feature request from GitHub issue
 */
export interface CreateFromGitHubIssueData {
  projectId: string;
  githubIssueId: number;
  githubIssueNumber: number;
  githubIssueUrl: string;
  title: string;
  description?: string | undefined;
  labels?: string[] | undefined;
  milestone?: string | undefined;
  githubAuthor?: string | undefined;
}

/**
 * Log an audit event for feature request mutations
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
    resourceType: 'feature_request',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Create a feature request from UI (manual submission)
 */
export async function createFeatureRequest(
  data: CreateFeatureRequestData,
  context: AuditContext
): Promise<FeatureRequest> {
  const db = getDb();

  const newFeatureRequest: NewFeatureRequest = {
    projectId: data.projectId,
    source: 'manual',
    title: data.title,
    description: data.description ?? null,
    labels: data.labels ?? null,
    priority: data.priority ?? 50,
    submittedBy: data.submittedBy ?? context.userId,
    status: 'pending',
  };

  const result = await db
    .insert(featureRequests)
    .values(newFeatureRequest)
    .returning();

  const featureRequest = result[0];
  if (!featureRequest) {
    throw new Error('Failed to create feature request');
  }

  await logAuditEvent(context, 'feature_request.create', featureRequest.id, {
    projectId: data.projectId,
    source: 'manual',
    title: data.title,
  });

  return featureRequest;
}

/**
 * Create a feature request from a GitHub issue
 */
export async function createFromGitHubIssue(
  data: CreateFromGitHubIssueData,
  context: AuditContext
): Promise<FeatureRequest> {
  const db = getDb();

  const newFeatureRequest: NewFeatureRequest = {
    projectId: data.projectId,
    source: 'github_issue',
    githubIssueId: data.githubIssueId,
    githubIssueNumber: data.githubIssueNumber,
    githubIssueUrl: data.githubIssueUrl,
    title: data.title,
    description: data.description ?? null,
    labels: data.labels ?? null,
    milestone: data.milestone ?? null,
    githubAuthor: data.githubAuthor ?? null,
    status: 'pending',
  };

  const result = await db
    .insert(featureRequests)
    .values(newFeatureRequest)
    .onConflictDoUpdate({
      target: [featureRequests.projectId, featureRequests.githubIssueId],
      set: {
        title: sql`excluded.title`,
        description: sql`excluded.description`,
        labels: sql`excluded.labels`,
        milestone: sql`excluded.milestone`,
        updatedAt: sql`now()`,
      },
    })
    .returning();

  const featureRequest = result[0];
  if (!featureRequest) {
    throw new Error('Failed to create feature request from GitHub issue');
  }

  await logAuditEvent(context, 'feature_request.create_from_github', featureRequest.id, {
    projectId: data.projectId,
    source: 'github_issue',
    githubIssueNumber: data.githubIssueNumber,
    title: data.title,
  });

  return featureRequest;
}

/**
 * Get a feature request by ID
 */
export async function getFeatureRequestById(id: string): Promise<FeatureRequest | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(featureRequests)
    .where(eq(featureRequests.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a feature request by GitHub issue ID
 */
export async function getFeatureRequestByGitHubIssue(
  projectId: string,
  githubIssueId: number
): Promise<FeatureRequest | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(featureRequests)
    .where(
      and(
        eq(featureRequests.projectId, projectId),
        eq(featureRequests.githubIssueId, githubIssueId)
      )
    )
    .limit(1);

  return result[0] ?? null;
}

/**
 * List feature requests for a project with filtering and pagination
 */
export async function listFeatureRequests(
  projectId: string,
  options: ListFeatureRequestsOptions = {}
): Promise<ListFeatureRequestsResult> {
  const db = getDb();
  const { limit = 20, offset = 0, filters = {}, orderBy = 'createdAt', orderDir = 'desc' } = options;

  // Build where conditions
  const conditions = [eq(featureRequests.projectId, projectId)];

  if (filters.status) {
    if (Array.isArray(filters.status)) {
      conditions.push(inArray(featureRequests.status, filters.status));
    } else {
      conditions.push(eq(featureRequests.status, filters.status));
    }
  }

  if (filters.source) {
    conditions.push(eq(featureRequests.source, filters.source));
  }

  // Query with pagination
  const orderColumn = orderBy === 'priority' ? featureRequests.priority :
                       orderBy === 'updatedAt' ? featureRequests.updatedAt :
                       featureRequests.createdAt;

  const result = await db
    .select()
    .from(featureRequests)
    .where(and(...conditions))
    .orderBy(orderDir === 'asc' ? orderColumn : desc(orderColumn))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ value: count() })
    .from(featureRequests)
    .where(and(...conditions));

  return {
    featureRequests: result,
    total: countResult[0]?.value ?? 0,
    limit,
    offset,
  };
}

/**
 * Update feature request status
 */
export async function updateFeatureRequestStatus(
  id: string,
  status: FeatureRequest['status'],
  context: AuditContext
): Promise<FeatureRequest> {
  const db = getDb();

  const updates: Partial<FeatureRequest> = {
    status,
    updatedAt: new Date(),
  };

  // Set timestamps based on status
  if (status === 'processing') {
    updates.processedAt = new Date();
  } else if (status === 'completed') {
    updates.completedAt = new Date();
  }

  const result = await db
    .update(featureRequests)
    .set(updates)
    .where(eq(featureRequests.id, id))
    .returning();

  const featureRequest = result[0];
  if (!featureRequest) {
    throw new Error('Feature request not found');
  }

  await logAuditEvent(context, 'feature_request.update_status', id, {
    newStatus: status,
  });

  return featureRequest;
}

/**
 * Link a mini-PRD to a feature request
 */
export async function linkMiniPrd(
  featureRequestId: string,
  prdId: string,
  context: AuditContext
): Promise<FeatureRequest> {
  const db = getDb();

  const result = await db
    .update(featureRequests)
    .set({
      miniPrdId: prdId,
      status: 'prd_generated',
      updatedAt: new Date(),
    })
    .where(eq(featureRequests.id, featureRequestId))
    .returning();

  const featureRequest = result[0];
  if (!featureRequest) {
    throw new Error('Feature request not found');
  }

  await logAuditEvent(context, 'feature_request.link_prd', featureRequestId, {
    prdId,
  });

  return featureRequest;
}

/**
 * Update feature request priority
 */
export async function updateFeatureRequestPriority(
  id: string,
  priority: number,
  context: AuditContext
): Promise<FeatureRequest> {
  const db = getDb();

  const result = await db
    .update(featureRequests)
    .set({
      priority: Math.max(0, Math.min(100, priority)),
      updatedAt: new Date(),
    })
    .where(eq(featureRequests.id, id))
    .returning();

  const featureRequest = result[0];
  if (!featureRequest) {
    throw new Error('Feature request not found');
  }

  await logAuditEvent(context, 'feature_request.update_priority', id, {
    priority,
  });

  return featureRequest;
}

/**
 * Delete (reject) a feature request
 */
export async function deleteFeatureRequest(
  id: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Soft delete by setting status to rejected
  const result = await db
    .update(featureRequests)
    .set({
      status: 'rejected',
      updatedAt: new Date(),
    })
    .where(eq(featureRequests.id, id))
    .returning();

  if (result.length > 0) {
    await logAuditEvent(context, 'feature_request.reject', id, {});
    return true;
  }

  return false;
}

/**
 * Get feature requests by status for a project
 */
export async function getFeatureRequestsByStatus(
  projectId: string,
  status: FeatureRequest['status'] | FeatureRequest['status'][]
): Promise<FeatureRequest[]> {
  const db = getDb();

  const statusCondition = Array.isArray(status)
    ? inArray(featureRequests.status, status)
    : eq(featureRequests.status, status);

  return db
    .select()
    .from(featureRequests)
    .where(and(eq(featureRequests.projectId, projectId), statusCondition))
    .orderBy(desc(featureRequests.priority), featureRequests.createdAt);
}

/**
 * Get pending feature requests that need processing
 */
export async function getPendingFeatureRequests(
  projectId?: string
): Promise<FeatureRequest[]> {
  const db = getDb();

  const conditions = [eq(featureRequests.status, 'pending')];
  if (projectId) {
    conditions.push(eq(featureRequests.projectId, projectId));
  }

  return db
    .select()
    .from(featureRequests)
    .where(and(...conditions))
    .orderBy(desc(featureRequests.priority), featureRequests.createdAt);
}

/**
 * Count stories linked to a feature request
 */
export async function countStoriesForFeatureRequest(
  featureRequestId: string
): Promise<{ total: number; completed: number; inProgress: number; open: number }> {
  const db = getDb();

  const result = await db
    .select({
      status: stories.status,
      count: count(),
    })
    .from(stories)
    .where(eq(stories.featureRequestId, featureRequestId))
    .groupBy(stories.status);

  const counts = {
    total: 0,
    completed: 0,
    inProgress: 0,
    open: 0,
  };

  for (const row of result) {
    const c = Number(row.count);
    counts.total += c;
    if (row.status === 'done') counts.completed = c;
    else if (row.status === 'in_progress') counts.inProgress = c;
    else if (row.status === 'open') counts.open = c;
  }

  return counts;
}

/**
 * Check and update feature request status based on story progress
 * Called after story status changes
 */
export async function updateFeatureRequestFromStoryProgress(
  featureRequestId: string,
  context: AuditContext
): Promise<FeatureRequest | null> {
  const counts = await countStoriesForFeatureRequest(featureRequestId);

  if (counts.total === 0) {
    return null;
  }

  const featureRequest = await getFeatureRequestById(featureRequestId);
  if (!featureRequest) {
    return null;
  }

  // Determine new status based on story progress
  let newStatus: FeatureRequest['status'] = featureRequest.status;

  if (counts.completed === counts.total) {
    // All stories done
    newStatus = 'completed';
  } else if (counts.inProgress > 0) {
    // At least one story in progress
    newStatus = 'in_progress';
  } else if (counts.open > 0 && featureRequest.status === 'stories_created') {
    // Stories created but not yet started
    newStatus = 'stories_created';
  }

  // Only update if status changed
  if (newStatus !== featureRequest.status) {
    return updateFeatureRequestStatus(featureRequestId, newStatus, context);
  }

  return featureRequest;
}

/**
 * Get feature requests with their story counts
 */
export async function getFeatureRequestsWithStoryCounts(
  projectId: string
): Promise<Array<FeatureRequest & { storyCounts: { total: number; completed: number; inProgress: number; open: number } }>> {
  const featureRequestsList = await listFeatureRequests(projectId, { limit: 100 });

  const results = await Promise.all(
    featureRequestsList.featureRequests.map(async (fr) => ({
      ...fr,
      storyCounts: await countStoriesForFeatureRequest(fr.id),
    }))
  );

  return results;
}
