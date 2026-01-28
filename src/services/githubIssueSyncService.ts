/**
 * GitHub Issue Sync Service
 * Handles bidirectional synchronization between GitHub issues and feature requests
 */

import { eq, and } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  githubIssueSyncConfig,
  featureRequests,
  projects,
  type GitHubIssueSyncConfig,
  type NewGitHubIssueSyncConfig,
} from '../db/schema/index.js';
import {
  createInstallationOctokit,
  getInstallationByOrgId,
} from './githubService.js';
import {
  createFromGitHubIssue,
  updateFeatureRequestStatus,
  type AuditContext,
} from './featureRequestService.js';
import logger from '../utils/logger.js';

/**
 * GitHub issue data structure
 */
export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  labels: Array<{ name: string }>;
  milestone: { title: string } | null;
  user: { login: string } | null;
  html_url: string;
  created_at: string;
  updated_at: string;
}

/**
 * Result of sync operation
 */
export interface SyncResult {
  imported: number;
  updated: number;
  closed: number;
  errors: string[];
}

/**
 * Get or create sync config for a project
 */
export async function getSyncConfig(projectId: string): Promise<GitHubIssueSyncConfig | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(githubIssueSyncConfig)
    .where(eq(githubIssueSyncConfig.projectId, projectId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create or update sync config for a project
 */
export async function upsertSyncConfig(
  projectId: string,
  config: Partial<NewGitHubIssueSyncConfig>
): Promise<GitHubIssueSyncConfig> {
  const db = getDb();

  const existing = await getSyncConfig(projectId);

  if (existing) {
    const result = await db
      .update(githubIssueSyncConfig)
      .set({
        ...config,
        updatedAt: new Date(),
      })
      .where(eq(githubIssueSyncConfig.projectId, projectId))
      .returning();

    return result[0]!;
  }

  const result = await db
    .insert(githubIssueSyncConfig)
    .values({
      projectId,
      ...config,
    })
    .returning();

  return result[0]!;
}

/**
 * Parse repository owner and name from URL
 */
function parseRepoUrl(repoUrl: string): { owner: string; repo: string } | null {
  // Handle various GitHub URL formats
  const patterns = [
    /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/,
    /^([\w.-]+)\/([\w.-]+)$/,
  ];

  for (const pattern of patterns) {
    const match = repoUrl.match(pattern);
    if (match && match[1] && match[2]) {
      return { owner: match[1], repo: match[2] };
    }
  }

  return null;
}

/**
 * Check if an issue matches label filters
 */
function matchesLabelFilter(
  issue: GitHubIssue,
  labelFilter: string[] | null
): boolean {
  if (!labelFilter || labelFilter.length === 0) {
    return true; // No filter means all issues
  }

  const issueLabels = issue.labels.map((l) => l.name.toLowerCase());
  return labelFilter.some((filter) =>
    issueLabels.includes(filter.toLowerCase())
  );
}

/**
 * Map a GitHub issue to feature request data
 */
function mapIssueToFeatureRequest(
  projectId: string,
  issue: GitHubIssue,
  _repoUrl: string
) {
  return {
    projectId,
    githubIssueId: issue.id,
    githubIssueNumber: issue.number,
    githubIssueUrl: issue.html_url,
    title: issue.title,
    description: issue.body ?? undefined,
    labels: issue.labels.map((l) => l.name),
    milestone: issue.milestone?.title ?? undefined,
    githubAuthor: issue.user?.login ?? undefined,
  };
}

/**
 * Sync issues from GitHub to feature requests
 */
export async function syncIssuesFromGitHub(
  projectId: string,
  orgId: string,
  context: AuditContext
): Promise<SyncResult> {
  const result: SyncResult = {
    imported: 0,
    updated: 0,
    closed: 0,
    errors: [],
  };

  const db = getDb();

  // Get project and sync config
  const projectResult = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  const project = projectResult[0];
  if (!project || !project.githubRepoUrl) {
    result.errors.push('Project not found or no GitHub repo configured');
    return result;
  }

  const syncConfig = await getSyncConfig(projectId);
  if (!syncConfig?.enabled) {
    result.errors.push('GitHub issue sync is not enabled for this project');
    return result;
  }

  // Get GitHub installation
  const installation = await getInstallationByOrgId(orgId);
  if (!installation) {
    result.errors.push('No GitHub installation found for this organization');
    return result;
  }

  // Parse repo URL
  const repoInfo = parseRepoUrl(project.githubRepoUrl);
  if (!repoInfo) {
    result.errors.push('Invalid GitHub repository URL');
    return result;
  }

  try {
    const octokit = await createInstallationOctokit(installation.installationId);

    // Fetch open issues (closed issues don't need to be synced in)
    const issues = await octokit.paginate(octokit.rest.issues.listForRepo, {
      owner: repoInfo.owner,
      repo: repoInfo.repo,
      state: 'open',
      per_page: 100,
    });

    for (const issue of issues) {
      // Skip pull requests (GitHub API returns PRs in issues endpoint)
      if (issue.pull_request) {
        continue;
      }

      const githubIssue = issue as unknown as GitHubIssue;

      // Check label filter
      if (!matchesLabelFilter(githubIssue, syncConfig.labelFilter)) {
        continue;
      }

      try {
        // Check if feature request already exists
        const existingResult = await db
          .select()
          .from(featureRequests)
          .where(
            and(
              eq(featureRequests.projectId, projectId),
              eq(featureRequests.githubIssueId, githubIssue.id)
            )
          )
          .limit(1);

        const existing = existingResult[0];

        if (existing) {
          // Update existing feature request if title changed
          if (existing.title !== githubIssue.title) {
            await db
              .update(featureRequests)
              .set({
                title: githubIssue.title,
                description: githubIssue.body,
                labels: githubIssue.labels.map((l) => l.name),
                updatedAt: new Date(),
              })
              .where(eq(featureRequests.id, existing.id));
            result.updated++;
          }
        } else {
          // Create new feature request
          await createFromGitHubIssue(
            mapIssueToFeatureRequest(projectId, githubIssue, project.githubRepoUrl),
            context
          );
          result.imported++;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        result.errors.push(`Failed to sync issue #${githubIssue.number}: ${message}`);
      }
    }

    // Update last sync timestamp
    await db
      .update(githubIssueSyncConfig)
      .set({ lastSyncAt: new Date() })
      .where(eq(githubIssueSyncConfig.projectId, projectId));

    logger.info('GitHub issue sync completed', {
      projectId,
      imported: result.imported,
      updated: result.updated,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    result.errors.push(`GitHub API error: ${message}`);
    logger.error('GitHub issue sync failed', { projectId, error: message });
  }

  return result;
}

/**
 * Close a GitHub issue when feature request is completed
 */
export async function closeGitHubIssue(
  featureRequestId: string,
  orgId: string,
  comment?: string
): Promise<boolean> {
  const db = getDb();

  // Get feature request with project info
  const featureRequestResult = await db
    .select({
      featureRequest: featureRequests,
      project: projects,
    })
    .from(featureRequests)
    .innerJoin(projects, eq(projects.id, featureRequests.projectId))
    .where(eq(featureRequests.id, featureRequestId))
    .limit(1);

  const row = featureRequestResult[0];
  if (!row || !row.featureRequest.githubIssueNumber || !row.project.githubRepoUrl) {
    return false;
  }

  // Get sync config
  const syncConfig = await getSyncConfig(row.featureRequest.projectId);
  if (!syncConfig?.enabled || syncConfig.syncDirection === 'import_only') {
    return false;
  }

  // Get GitHub installation
  const installation = await getInstallationByOrgId(orgId);
  if (!installation) {
    return false;
  }

  // Parse repo URL
  const repoInfo = parseRepoUrl(row.project.githubRepoUrl);
  if (!repoInfo) {
    return false;
  }

  try {
    const octokit = await createInstallationOctokit(installation.installationId);

    // Add completion comment if provided
    if (comment) {
      await octokit.rest.issues.createComment({
        owner: repoInfo.owner,
        repo: repoInfo.repo,
        issue_number: row.featureRequest.githubIssueNumber,
        body: comment,
      });
    }

    // Close the issue
    await octokit.rest.issues.update({
      owner: repoInfo.owner,
      repo: repoInfo.repo,
      issue_number: row.featureRequest.githubIssueNumber,
      state: 'closed',
    });

    // Add completion label if configured
    if (syncConfig.completionLabel) {
      await octokit.rest.issues.addLabels({
        owner: repoInfo.owner,
        repo: repoInfo.repo,
        issue_number: row.featureRequest.githubIssueNumber,
        labels: [syncConfig.completionLabel],
      });
    }

    logger.info('GitHub issue closed', {
      featureRequestId,
      issueNumber: row.featureRequest.githubIssueNumber,
    });

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Failed to close GitHub issue', {
      featureRequestId,
      error: message,
    });
    return false;
  }
}

/**
 * Add a comment to a GitHub issue
 */
export async function addCommentToIssue(
  featureRequestId: string,
  orgId: string,
  comment: string
): Promise<boolean> {
  const db = getDb();

  // Get feature request with project info
  const featureRequestResult = await db
    .select({
      featureRequest: featureRequests,
      project: projects,
    })
    .from(featureRequests)
    .innerJoin(projects, eq(projects.id, featureRequests.projectId))
    .where(eq(featureRequests.id, featureRequestId))
    .limit(1);

  const row = featureRequestResult[0];
  if (!row || !row.featureRequest.githubIssueNumber || !row.project.githubRepoUrl) {
    return false;
  }

  // Get sync config
  const syncConfig = await getSyncConfig(row.featureRequest.projectId);
  if (!syncConfig?.enabled || syncConfig.syncDirection === 'import_only') {
    return false;
  }

  // Get GitHub installation
  const installation = await getInstallationByOrgId(orgId);
  if (!installation) {
    return false;
  }

  // Parse repo URL
  const repoInfo = parseRepoUrl(row.project.githubRepoUrl);
  if (!repoInfo) {
    return false;
  }

  try {
    const octokit = await createInstallationOctokit(installation.installationId);

    await octokit.rest.issues.createComment({
      owner: repoInfo.owner,
      repo: repoInfo.repo,
      issue_number: row.featureRequest.githubIssueNumber,
      body: comment,
    });

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Failed to add comment to GitHub issue', {
      featureRequestId,
      error: message,
    });
    return false;
  }
}

/**
 * Handle GitHub webhook payload for issue events
 */
export async function handleIssueWebhook(
  payload: {
    action: string;
    issue: GitHubIssue;
    repository: { full_name: string };
  },
  context: AuditContext
): Promise<{ handled: boolean; message: string }> {
  const db = getDb();

  // Find project by repository URL
  const repoUrl = `https://github.com/${payload.repository.full_name}`;
  const projectResult = await db
    .select()
    .from(projects)
    .where(eq(projects.githubRepoUrl, repoUrl))
    .limit(1);

  const project = projectResult[0];
  if (!project) {
    return { handled: false, message: 'No project found for this repository' };
  }

  // Check sync config
  const syncConfig = await getSyncConfig(project.id);
  if (!syncConfig?.enabled) {
    return { handled: false, message: 'Sync not enabled for this project' };
  }

  // Check label filter
  if (!matchesLabelFilter(payload.issue, syncConfig.labelFilter)) {
    return { handled: false, message: 'Issue does not match label filter' };
  }

  switch (payload.action) {
    case 'opened':
    case 'reopened': {
      // Create or update feature request
      await createFromGitHubIssue(
        mapIssueToFeatureRequest(project.id, payload.issue, repoUrl),
        context
      );
      return { handled: true, message: `Feature request created/updated for issue #${payload.issue.number}` };
    }

    case 'closed': {
      // Find and update feature request status
      const frResult = await db
        .select()
        .from(featureRequests)
        .where(
          and(
            eq(featureRequests.projectId, project.id),
            eq(featureRequests.githubIssueId, payload.issue.id)
          )
        )
        .limit(1);

      const fr = frResult[0];
      if (fr && fr.status !== 'completed' && fr.status !== 'rejected') {
        await updateFeatureRequestStatus(fr.id, 'rejected', context);
        return { handled: true, message: `Feature request rejected (issue #${payload.issue.number} closed)` };
      }
      return { handled: false, message: 'No action needed for closed issue' };
    }

    case 'edited': {
      // Update feature request title/description
      const frResult = await db
        .select()
        .from(featureRequests)
        .where(
          and(
            eq(featureRequests.projectId, project.id),
            eq(featureRequests.githubIssueId, payload.issue.id)
          )
        )
        .limit(1);

      const fr = frResult[0];
      if (fr) {
        await db
          .update(featureRequests)
          .set({
            title: payload.issue.title,
            description: payload.issue.body,
            labels: payload.issue.labels.map((l) => l.name),
            updatedAt: new Date(),
          })
          .where(eq(featureRequests.id, fr.id));
        return { handled: true, message: `Feature request updated from issue #${payload.issue.number}` };
      }
      return { handled: false, message: 'Feature request not found' };
    }

    default:
      return { handled: false, message: `Unhandled action: ${payload.action}` };
  }
}
