/**
 * PM Agent Monitor Service
 * Provides always-on monitoring for each project's PM Agent
 * Runs continuously to detect and fix issues, stuck stories, and manage work
 */

import { spawn } from 'child_process';
import { eq, and, desc, lt, sql, ne, or, isNull, count, inArray, gte, notExists } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projects,
  prds,
  stories,
  runs,
  featureRequests,
  projectOrchestration,
  systemHealthEvents,
  type Story,
  type FeatureRequest,
} from '../db/schema/index.js';
import logger from '../utils/logger.js';

/**
 * PM Agent Monitor configuration
 */
export interface PmMonitorConfig {
  /** How often to run checks (in milliseconds) */
  checkIntervalMs: number;
  /** How long before a story is considered stuck (in minutes) */
  stuckThresholdMinutes: number;
  /** Maximum validation failures before escalating */
  maxValidationFailures: number;
  /** Whether to auto-fix issues */
  autoRemediate: boolean;
  /** Whether to auto-create new stories for blockers */
  autoCreateStoriesForBlockers: boolean;
}

/**
 * Default PM Monitor configuration
 */
export const DEFAULT_PM_MONITOR_CONFIG: PmMonitorConfig = {
  checkIntervalMs: 60000, // 1 minute
  stuckThresholdMinutes: 30, // 30 minutes
  maxValidationFailures: 3,
  autoRemediate: true,
  autoCreateStoriesForBlockers: true,
};

/**
 * Health check result for a project
 */
export interface ProjectHealthCheck {
  projectId: string;
  projectName: string;
  status: 'healthy' | 'warning' | 'critical';
  issues: ProjectIssue[];
  recommendations: string[];
  lastCheckedAt: Date;
}

/**
 * Issue detected by PM Agent
 */
export interface ProjectIssue {
  type: 'stuck_story' | 'blocked_story' | 'failed_run' | 'missing_dependency' |
        'validation_failure' | 'stale_feature_request' | 'circular_dependency' |
        'orphaned_story' | 'no_progress' | 'orchestration_stalled' | 'orchestration_missing';
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  affectedEntityId?: string;
  affectedEntityType?: 'story' | 'run' | 'feature_request' | 'project';
  suggestedAction?: string;
  autoRemediable: boolean;
}

/**
 * Remediation action taken by PM Agent
 */
export interface RemediationAction {
  type: 'reopen_story' | 'add_feedback' | 'adjust_priority' | 'unblock_story' |
        'cancel_run' | 'create_story' | 'notify_user' | 'reactivate_orchestration' | 'create_orchestration';
  entityId: string;
  entityType: 'story' | 'run' | 'feature_request' | 'project';
  description: string;
  success: boolean;
  error?: string;
}

/**
 * PM Agent Monitor result
 */
export interface MonitorResult {
  projectId: string;
  healthCheck: ProjectHealthCheck;
  remediationActions: RemediationAction[];
  runAt: Date;
}

/**
 * Check if Claude CLI is available for PM analysis
 */
async function isClaudeCliAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--version'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
    });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    setTimeout(() => {
      child.kill();
      resolve(false);
    }, 5000);
  });
}

/**
 * Get PRD IDs for a project
 */
async function getPrdIdsForProject(projectId: string): Promise<string[]> {
  const db = getDb();
  const result = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId));
  return result.map(r => r.id);
}

/**
 * Get stuck stories (in_progress for too long)
 */
async function getStuckStories(
  projectId: string,
  thresholdMinutes: number
): Promise<Story[]> {
  const db = getDb();
  const threshold = new Date(Date.now() - thresholdMinutes * 60 * 1000);

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  // Get stories that have been in_progress with no recent run activity
  // Exclude stories that have an active (running) run - those are actively being worked on
  const result = await db
    .select()
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'in_progress'),
        or(
          isNull(stories.lastValidatedAt),
          lt(stories.lastValidatedAt, threshold)
        ),
        // Don't flag stories as stuck if they have an active run
        notExists(
          db.select({ id: runs.id })
            .from(runs)
            .where(
              and(
                eq(runs.storyId, stories.id),
                eq(runs.status, 'running')
              )
            )
        ),
        // Don't flag stories with a recent successful run awaiting PM evaluation
        notExists(
          db.select({ id: runs.id })
            .from(runs)
            .where(
              and(
                eq(runs.storyId, stories.id),
                eq(runs.status, 'success'),
                gte(runs.completedAt, threshold)
              )
            )
        )
      )
    );

  return result;
}

/**
 * Get blocked stories with unmet dependencies
 */
async function getBlockedStories(projectId: string): Promise<Story[]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  // Get all stories for the project
  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  const storyMap = new Map(allStories.map(story => [story.storyId, story]));
  const blockedStories: Story[] = [];

  for (const story of allStories) {
    if (story.status === 'blocked' && story.dependsOn && story.dependsOn.length > 0) {
      // Check if all dependencies are met
      const unmetDeps = story.dependsOn.filter(depId => {
        const dep = storyMap.get(depId);
        return dep && dep.status !== 'done';
      });

      if (unmetDeps.length > 0) {
        blockedStories.push(story);
      }
    }
  }

  return blockedStories;
}

/**
 * Get stories with repeated validation failures
 */
async function getRepeatedlyFailingStories(
  projectId: string,
  maxFailures: number
): Promise<Story[]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  const result = await db
    .select()
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        gte(stories.validationFailures, maxFailures),
        ne(stories.status, 'done')
      )
    );

  return result;
}

/**
 * Get stale pending feature requests
 */
async function getStaleFeatureRequests(
  projectId: string,
  staleThresholdMinutes: number
): Promise<FeatureRequest[]> {
  const db = getDb();
  const threshold = new Date(Date.now() - staleThresholdMinutes * 60 * 1000);

  const result = await db
    .select()
    .from(featureRequests)
    .where(
      and(
        eq(featureRequests.projectId, projectId),
        eq(featureRequests.status, 'pending'),
        lt(featureRequests.createdAt, threshold)
      )
    );

  return result;
}

/**
 * Get failed runs without retry
 * @internal Reserved for future remediation use
 */
export async function getFailedRunsWithoutRetry(projectId: string): Promise<typeof runs.$inferSelect[]> {
  const db = getDb();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  const result = await db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        eq(runs.status, 'failed'),
        lt(runs.completedAt, oneHourAgo)
      )
    )
    .orderBy(desc(runs.completedAt))
    .limit(10);

  return result;
}

/**
 * Detect circular dependencies in stories
 */
async function detectCircularDependencies(projectId: string): Promise<string[][]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  const storyMap = new Map(allStories.map(story => [story.storyId, story]));
  const cycles: string[][] = [];

  // Simple cycle detection using DFS
  function findCycle(startId: string, visited: Set<string>, path: string[]): string[] | null {
    if (visited.has(startId)) {
      const cycleStart = path.indexOf(startId);
      if (cycleStart !== -1) {
        return path.slice(cycleStart);
      }
      return null;
    }

    const story = storyMap.get(startId);
    if (!story || !story.dependsOn) return null;

    visited.add(startId);
    path.push(startId);

    for (const depId of story.dependsOn) {
      const cycle = findCycle(depId, visited, path);
      if (cycle) return cycle;
    }

    path.pop();
    return null;
  }

  for (const [storyId] of storyMap) {
    const cycle = findCycle(storyId, new Set(), []);
    if (cycle && !cycles.some(c => c.length === cycle.length && c.every((id, i) => id === cycle[i]))) {
      cycles.push(cycle);
    }
  }

  return cycles;
}

/**
 * Check project progress (no stories completed recently)
 */
async function checkProjectProgress(projectId: string): Promise<boolean> {
  const db = getDb();
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return true; // No PRDs means no stories to track

  const result = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'done'),
        gte(stories.completedAt, oneDayAgo)
      )
    );

  return (result[0]?.count ?? 0) > 0;
}

/**
 * Check if orchestration is stalled (completed but has open stories waiting)
 * Returns the count of open stories if stalled, 0 otherwise
 */
async function checkOrchestrationStalled(projectId: string): Promise<number> {
  const db = getDb();

  // Check orchestration status
  const orchResult = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  const orch = orchResult[0];
  // Only check if orchestration exists and is completed
  if (!orch || orch.status !== 'completed') {
    return 0;
  }

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return 0;

  // Count open stories that could be worked on
  const openStoriesResult = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'open')
      )
    );

  return openStoriesResult[0]?.count ?? 0;
}

/**
 * Check if orchestration is missing (no orchestration but has open stories waiting)
 * Returns the count of open stories if missing, 0 otherwise
 */
async function checkOrchestrationMissing(projectId: string): Promise<number> {
  const db = getDb();

  // Check orchestration status
  const orchResult = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  // Only check if orchestration doesn't exist
  if (orchResult.length > 0) {
    return 0;
  }

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return 0;

  // Count open stories that could be worked on
  const openStoriesResult = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'open')
      )
    );

  return openStoriesResult[0]?.count ?? 0;
}

/**
 * Run health check for a single project
 */
export async function runProjectHealthCheck(
  projectId: string,
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<ProjectHealthCheck> {
  const db = getDb();
  const issues: ProjectIssue[] = [];
  const recommendations: string[] = [];

  // Get project info
  const projectResult = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  const project = projectResult[0];
  if (!project) {
    return {
      projectId,
      projectName: 'Unknown',
      status: 'critical',
      issues: [{
        type: 'no_progress',
        severity: 'critical',
        description: 'Project not found',
        autoRemediable: false,
      }],
      recommendations: [],
      lastCheckedAt: new Date(),
    };
  }

  // Check for stuck stories
  const stuckStories = await getStuckStories(projectId, config.stuckThresholdMinutes);
  for (const story of stuckStories) {
    issues.push({
      type: 'stuck_story',
      severity: 'high',
      description: `Story ${story.storyId} has been in progress for too long`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Investigate run logs and consider reopening',
      autoRemediable: true,
    });
  }

  // Check for blocked stories
  const blockedStories = await getBlockedStories(projectId);
  for (const story of blockedStories) {
    issues.push({
      type: 'blocked_story',
      severity: 'medium',
      description: `Story ${story.storyId} is blocked on unmet dependencies: ${story.dependsOn?.join(', ')}`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Complete dependency stories first',
      autoRemediable: false,
    });
  }

  // Check for validation failures
  const failingStories = await getRepeatedlyFailingStories(projectId, config.maxValidationFailures);
  for (const story of failingStories) {
    issues.push({
      type: 'validation_failure',
      severity: 'high',
      description: `Story ${story.storyId} has failed validation ${story.validationFailures} times`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Review acceptance criteria or simplify requirements',
      autoRemediable: true,
    });
  }

  // Check for stale feature requests
  const staleRequests = await getStaleFeatureRequests(projectId, 60); // 1 hour
  for (const fr of staleRequests) {
    issues.push({
      type: 'stale_feature_request',
      severity: 'medium',
      description: `Feature request "${fr.title}" has been pending for over an hour`,
      affectedEntityId: fr.id,
      affectedEntityType: 'feature_request',
      suggestedAction: 'Process feature request to generate stories',
      autoRemediable: true,
    });
  }

  // Check for circular dependencies
  const cycles = await detectCircularDependencies(projectId);
  for (const cycle of cycles) {
    issues.push({
      type: 'circular_dependency',
      severity: 'critical',
      description: `Circular dependency detected: ${cycle.join(' -> ')} -> ${cycle[0]}`,
      autoRemediable: false,
    });
    recommendations.push(`Break circular dependency by removing one of the dependsOn relationships in: ${cycle.join(', ')}`);
  }

  // Check project progress
  const hasProgress = await checkProjectProgress(projectId);
  if (!hasProgress) {
    issues.push({
      type: 'no_progress',
      severity: 'medium',
      description: 'No stories completed in the last 24 hours',
      autoRemediable: false,
    });
    recommendations.push('Review blocked stories and orchestration status');
  }

  // Check for stalled orchestration (completed but has open stories)
  const stalledOpenCount = await checkOrchestrationStalled(projectId);
  if (stalledOpenCount > 0) {
    issues.push({
      type: 'orchestration_stalled',
      severity: 'high',
      description: `Orchestration is marked completed but ${stalledOpenCount} open stories are waiting`,
      affectedEntityId: projectId,
      affectedEntityType: 'project',
      suggestedAction: 'Reactivate orchestration to process pending stories',
      autoRemediable: true,
    });
    recommendations.push(`Reactivate orchestration - ${stalledOpenCount} stories are ready to be processed`);
  }

  // Check for missing orchestration (no orchestration but has open stories)
  const missingOpenCount = await checkOrchestrationMissing(projectId);
  if (missingOpenCount > 0) {
    issues.push({
      type: 'orchestration_missing',
      severity: 'high',
      description: `No orchestration configured but ${missingOpenCount} open stories are waiting`,
      affectedEntityId: projectId,
      affectedEntityType: 'project',
      suggestedAction: 'Configure orchestration to start processing stories',
      autoRemediable: true,
    });
    recommendations.push(`Configure orchestration - ${missingOpenCount} stories are ready to be processed`);
  }

  // Determine overall status
  let status: 'healthy' | 'warning' | 'critical' = 'healthy';
  if (issues.some(i => i.severity === 'critical')) {
    status = 'critical';
  } else if (issues.some(i => i.severity === 'high')) {
    status = 'warning';
  } else if (issues.length > 3) {
    status = 'warning';
  }

  // Generate recommendations
  if (stuckStories.length > 0) {
    recommendations.push(`Review ${stuckStories.length} stuck stories and consider adjusting complexity`);
  }
  if (blockedStories.length > 0) {
    recommendations.push(`Prioritize completing dependencies for ${blockedStories.length} blocked stories`);
  }

  return {
    projectId,
    projectName: project.name,
    status,
    issues,
    recommendations,
    lastCheckedAt: new Date(),
  };
}

/**
 * Attempt to remediate an issue
 */
export async function remediateIssue(
  issue: ProjectIssue,
  _projectId: string
): Promise<RemediationAction | null> {
  if (!issue.autoRemediable || !issue.affectedEntityId) {
    return null;
  }

  const db = getDb();

  switch (issue.type) {
    case 'stuck_story': {
      // Safety check: don't reopen if there's an active run for this story
      const activeRuns = await db
        .select({ id: runs.id })
        .from(runs)
        .where(
          and(
            eq(runs.storyId, issue.affectedEntityId),
            eq(runs.status, 'running')
          )
        )
        .limit(1);

      if (activeRuns.length > 0) {
        logger.info('[PMMonitor] Skipping stuck_story remediation - story has active run', {
          storyId: issue.affectedEntityId,
          runId: activeRuns[0]?.id,
        });
        return null;
      }

      // Reopen stuck story with feedback
      const result = await db
        .update(stories)
        .set({
          status: 'open',
          pmFeedback: sql`array_append(COALESCE(${stories.pmFeedback}, ARRAY[]::text[]), ${'PM Agent: Story was stuck, reopened for retry'})`,
        })
        .where(eq(stories.id, issue.affectedEntityId))
        .returning();

      return {
        type: 'reopen_story',
        entityId: issue.affectedEntityId,
        entityType: 'story',
        description: 'Reopened stuck story for retry',
        success: result.length > 0,
      };
    }

    case 'validation_failure': {
      // Add feedback to guide next attempt
      const result = await db
        .update(stories)
        .set({
          status: 'open',
          priority: sql`GREATEST(0, ${stories.priority} - 10)`, // Lower priority
          pmFeedback: sql`array_append(COALESCE(${stories.pmFeedback}, ARRAY[]::text[]), ${'PM Agent: Multiple validation failures - lowered priority and reopened'})`,
        })
        .where(eq(stories.id, issue.affectedEntityId))
        .returning();

      return {
        type: 'add_feedback',
        entityId: issue.affectedEntityId,
        entityType: 'story',
        description: 'Added PM feedback and lowered priority for failing story',
        success: result.length > 0,
      };
    }

    case 'stale_feature_request': {
      // Mark for processing (will be picked up by feature request worker)
      const result = await db
        .update(featureRequests)
        .set({
          status: 'processing',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(featureRequests.id, issue.affectedEntityId),
            eq(featureRequests.status, 'pending')
          )
        )
        .returning();

      return {
        type: 'adjust_priority',
        entityId: issue.affectedEntityId,
        entityType: 'feature_request',
        description: 'Triggered processing of stale feature request',
        success: result.length > 0,
      };
    }

    case 'orchestration_stalled': {
      // Reactivate orchestration to process pending stories
      const result = await db
        .update(projectOrchestration)
        .set({
          status: 'active',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(projectOrchestration.projectId, issue.affectedEntityId),
            eq(projectOrchestration.status, 'completed')
          )
        )
        .returning();

      logger.info('PM Agent reactivated stalled orchestration', {
        projectId: issue.affectedEntityId,
        success: result.length > 0,
      });

      return {
        type: 'reactivate_orchestration',
        entityId: issue.affectedEntityId,
        entityType: 'project',
        description: 'Reactivated orchestration to process pending stories',
        success: result.length > 0,
      };
    }

    case 'orchestration_missing': {
      // Create orchestration to start processing pending stories
      const result = await db
        .insert(projectOrchestration)
        .values({
          projectId: issue.affectedEntityId,
          status: 'active',
          maxConcurrentRuns: 1,
          activeRunCount: 0,
        })
        .returning();

      logger.info('PM Agent created missing orchestration', {
        projectId: issue.affectedEntityId,
        success: result.length > 0,
      });

      return {
        type: 'create_orchestration',
        entityId: issue.affectedEntityId,
        entityType: 'project',
        description: 'Created orchestration to start processing pending stories',
        success: result.length > 0,
      };
    }

    default:
      return null;
  }
}

/**
 * Run full PM Agent monitor cycle for a project
 */
export async function runPmAgentMonitor(
  projectId: string,
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<MonitorResult> {
  logger.info('Running PM Agent monitor', { projectId });

  // Run health check
  const healthCheck = await runProjectHealthCheck(projectId, config);

  // Record health check event
  const db = getDb();
  await db.insert(systemHealthEvents).values({
    eventType: healthCheck.status === 'healthy' ? 'pm_health_check_healthy' :
               healthCheck.status === 'warning' ? 'pm_health_check_warning' : 'pm_health_check_critical',
    projectId,
    details: {
      source: 'pm_agent_monitor',
      message: `PM Agent health check: ${healthCheck.status} (${healthCheck.issues.length} issues)`,
      projectName: healthCheck.projectName,
      issueCount: healthCheck.issues.length,
      issues: healthCheck.issues.slice(0, 5), // Limit for storage
    },
  });

  const remediationActions: RemediationAction[] = [];

  // Attempt remediation if enabled
  if (config.autoRemediate) {
    for (const issue of healthCheck.issues) {
      if (issue.autoRemediable) {
        const action = await remediateIssue(issue, projectId);
        if (action) {
          remediationActions.push(action);
          logger.info('PM Agent remediation action', {
            projectId,
            action: action.type,
            success: action.success,
          });
        }
      }
    }
  }

  return {
    projectId,
    healthCheck,
    remediationActions,
    runAt: new Date(),
  };
}

/**
 * Get all active projects that need monitoring
 */
export async function getProjectsForMonitoring(): Promise<string[]> {
  const db = getDb();

  // Get projects with active/completed orchestration or pending work
  // Include 'completed' projects because new stories may have been added
  const result = await db
    .select({ projectId: projects.id })
    .from(projects)
    .leftJoin(projectOrchestration, eq(projectOrchestration.projectId, projects.id))
    .where(
      and(
        eq(projects.status, 'active'),
        or(
          eq(projectOrchestration.status, 'active'),
          eq(projectOrchestration.status, 'completed'), // Monitor completed projects for new work
          isNull(projectOrchestration.status) // Projects without orchestration also need monitoring
        )
      )
    );

  return result.map(r => r.projectId);
}

/**
 * Run PM Agent monitor for all active projects
 */
export async function runGlobalPmMonitor(
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<MonitorResult[]> {
  const projectIds = await getProjectsForMonitoring();
  const results: MonitorResult[] = [];

  for (const projectId of projectIds) {
    try {
      const result = await runPmAgentMonitor(projectId, config);
      results.push(result);
    } catch (error) {
      logger.error('PM Agent monitor failed for project', {
        projectId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return results;
}

/**
 * Generate AI-powered analysis of project health using Claude
 */
export async function generateAiHealthAnalysis(
  healthCheck: ProjectHealthCheck
): Promise<string | null> {
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    return null;
  }

  const prompt = `Analyze this project health check and provide actionable recommendations:

Project: ${healthCheck.projectName}
Status: ${healthCheck.status}

Issues:
${healthCheck.issues.map(i => `- [${i.severity}] ${i.type}: ${i.description}`).join('\n')}

Provide:
1. Root cause analysis (1-2 sentences)
2. Priority actions (top 3)
3. Prevention strategies

Keep response under 200 words. Be direct and actionable.`;

  return new Promise((resolve) => {
    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env: { ...process.env, NO_COLOR: '1' },
    });

    let output = '';
    child.stdin?.write(prompt);
    child.stdin?.end();
    child.stdout?.on('data', (data: Buffer) => { output += data.toString(); });
    child.on('close', (code) => {
      resolve(code === 0 ? output.trim() : null);
    });
    child.on('error', () => resolve(null));

    setTimeout(() => {
      child.kill();
      resolve(null);
    }, 30000);
  });
}
