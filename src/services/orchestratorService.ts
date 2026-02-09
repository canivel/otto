/**
 * Orchestrator Service
 *
 * The core autonomous loop that continuously:
 * 1. Monitors active projects for pending work
 * 2. Picks the next story based on priority and dependencies
 * 3. Assigns the appropriate agent type
 * 4. Creates runs and enqueues jobs
 *
 * This replaces manual "Start Run" clicks with 24/7 autonomous operation.
 */

import { eq, and, desc, inArray, sql, ne } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projectOrchestration,
  stories,
  runs,
  prds,
  agents,
  projectAgents,
  agentWorkAssignments,
  type ProjectOrchestration,
  type Agent,
} from '../db/schema/index.js';
import { enqueueRunJob } from '../queues/runQueue.js';
import { logHealthEvent, recoverStuckRun } from './healthMonitorService.js';
import { inferAgentTypeFromStory } from './agentService.js';
import { logger } from '../utils/logger.js';
import {
  getSystemWarnings,
  type SystemWarning,
  type SystemWarningsSummary,
} from './systemWarningsService.js';
import { hasBlockingQuestions, createQuestion } from './pmQuestionService.js';
import { scanStoryForDependencies } from './storyDependencyService.js';
import { getProjectSecretsMetadata } from './projectSecretsService.js';

/**
 * Orchestrator configuration
 */
export interface OrchestratorConfig {
  /** How often to check for work (default: 5000ms = 5 seconds) */
  pollIntervalMs: number;
  /** Maximum projects to process concurrently (default: 10) */
  maxConcurrentProjects: number;
  /** Whether to auto-start on server boot (default: true) */
  autoStart: boolean;
  /** How often to check system warnings (default: 60000ms = 1 minute) */
  warningsCheckIntervalMs: number;
  /** Whether to auto-remediate issues when possible (default: true) */
  autoRemediate: boolean;
}

const DEFAULT_CONFIG: OrchestratorConfig = {
  pollIntervalMs: 5000,
  maxConcurrentProjects: 10,
  autoStart: true,
  warningsCheckIntervalMs: 60000,
  autoRemediate: true,
};

/**
 * Work item representing a story ready to be worked on
 */
export interface WorkItem {
  projectId: string;
  prdId: string;
  storyId: string;
  storyUuid: string;
  priority: number;
  recommendedAgentType: string;
  pmFeedback: string[] | null;
}

/**
 * Orchestrator status
 */
export interface OrchestratorStatus {
  isRunning: boolean;
  startedAt: Date | null;
  activeProjects: number;
  totalWorkAssigned: number;
  lastPollAt: Date | null;
}

// Module state
let isRunning = false;
let orchestratorInterval: NodeJS.Timeout | null = null;
let warningsInterval: NodeJS.Timeout | null = null;
let startedAt: Date | null = null;
let lastPollAt: Date | null = null;
let totalWorkAssigned = 0;
let totalRemediationsAttempted = 0;
let config: OrchestratorConfig = { ...DEFAULT_CONFIG };
let cachedWarningsSummary: Map<string, SystemWarningsSummary> = new Map();

/**
 * Start the orchestrator
 */
export async function startOrchestrator(customConfig?: Partial<OrchestratorConfig>): Promise<void> {
  if (isRunning) {
    logger.warn('[Orchestrator] Already running, ignoring start request');
    return;
  }

  config = { ...DEFAULT_CONFIG, ...customConfig };
  isRunning = true;
  startedAt = new Date();
  totalWorkAssigned = 0;
  totalRemediationsAttempted = 0;
  cachedWarningsSummary.clear();

  logger.info('[Orchestrator] Starting autonomous orchestration loop', {
    pollIntervalMs: config.pollIntervalMs,
    maxConcurrentProjects: config.maxConcurrentProjects,
    warningsCheckIntervalMs: config.warningsCheckIntervalMs,
    autoRemediate: config.autoRemediate,
  });

  await logHealthEvent('orchestrator_started', {
    config: {
      pollIntervalMs: config.pollIntervalMs,
      maxConcurrentProjects: config.maxConcurrentProjects,
      warningsCheckIntervalMs: config.warningsCheckIntervalMs,
      autoRemediate: config.autoRemediate,
    },
  });

  // Start the main loop
  orchestratorInterval = setInterval(() => {
    void orchestrationCycle();
  }, config.pollIntervalMs);

  // Start the warnings check loop
  warningsInterval = setInterval(() => {
    void warningsCheckCycle();
  }, config.warningsCheckIntervalMs);

  // Run immediately on start
  void orchestrationCycle();
  void warningsCheckCycle();
}

/**
 * Stop the orchestrator
 */
export async function stopOrchestrator(): Promise<void> {
  if (!isRunning) {
    logger.warn('[Orchestrator] Not running, ignoring stop request');
    return;
  }

  logger.info('[Orchestrator] Stopping orchestration loop');

  if (orchestratorInterval) {
    clearInterval(orchestratorInterval);
    orchestratorInterval = null;
  }

  if (warningsInterval) {
    clearInterval(warningsInterval);
    warningsInterval = null;
  }

  isRunning = false;

  await logHealthEvent('orchestrator_stopped', {
    totalWorkAssigned,
    totalRemediationsAttempted,
    runDurationMs: startedAt ? Date.now() - startedAt.getTime() : 0,
  });

  startedAt = null;
  cachedWarningsSummary.clear();
}

/**
 * Get orchestrator status
 */
export function getOrchestratorStatus(): OrchestratorStatus {
  return {
    isRunning,
    startedAt,
    activeProjects: 0, // Will be computed on demand if needed
    totalWorkAssigned,
    lastPollAt,
  };
}

/**
 * Validate and fix stale activeRunCount values
 * This prevents projects from being stuck when runs complete but count isn't decremented
 */
async function validateAndFixActiveRunCounts(): Promise<void> {
  const db = getDb();

  try {
    // Get all active orchestrations with activeRunCount > 0
    const orchestrations = await db
      .select()
      .from(projectOrchestration)
      .where(
        and(
          eq(projectOrchestration.status, 'active'),
          sql`${projectOrchestration.activeRunCount} > 0`
        )
      );

    for (const orch of orchestrations) {
      // Count actual pending/running runs for this project
      const actualRunsResult = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(runs)
        .where(
          and(
            eq(runs.projectId, orch.projectId),
            inArray(runs.status, ['pending', 'running'])
          )
        );

      const actualRunCount = actualRunsResult[0]?.count ?? 0;

      // If counts don't match, fix it
      if (orch.activeRunCount !== actualRunCount) {
        logger.warn('[Orchestrator] Detected stale activeRunCount, fixing', {
          projectId: orch.projectId,
          staleCount: orch.activeRunCount,
          actualCount: actualRunCount,
        });

        await db
          .update(projectOrchestration)
          .set({
            activeRunCount: actualRunCount,
            currentRunId: actualRunCount === 0 ? null : orch.currentRunId,
            updatedAt: new Date(),
          })
          .where(eq(projectOrchestration.id, orch.id));

        await logHealthEvent('stale_run_count_fixed', {
          projectId: orch.projectId,
          staleCount: orch.activeRunCount,
          actualCount: actualRunCount,
        });
      }
    }
  } catch (error) {
    logger.error('[Orchestrator] Error validating active run counts', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Main orchestration cycle - runs every pollIntervalMs
 */
async function orchestrationCycle(): Promise<void> {
  if (!isRunning) return;

  lastPollAt = new Date();

  try {
    // 0. Validate and fix stale activeRunCount values first
    await validateAndFixActiveRunCounts();

    // 1. Get all active projects
    const activeProjects = await getActiveProjects();

    if (activeProjects.length === 0) {
      return; // No work to do
    }

    // 2. For each project with capacity, find and assign work
    for (const project of activeProjects.slice(0, config.maxConcurrentProjects)) {
      if (project.activeRunCount < project.maxConcurrentRuns) {
        try {
          const workItem = await findNextWork(project.projectId);
          if (workItem) {
            await assignAgentToWork(workItem, project);
          } else {
            // No more work available - check if project is complete
            await checkProjectCompletion(project.projectId);
          }
        } catch (error) {
          logger.error('[Orchestrator] Error processing project', {
            projectId: project.projectId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  } catch (error) {
    logger.error('[Orchestrator] Cycle error', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Get all projects with active orchestration
 */
async function getActiveProjects(): Promise<ProjectOrchestration[]> {
  const db = getDb();

  return db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.status, 'active'));
}

/**
 * Find the next work item for a project
 * Ordered by priority (DESC) then storyId (ASC)
 * Respects dependencies (all deps must be 'done')
 */
export async function findNextWork(projectId: string): Promise<WorkItem | null> {
  const db = getDb();

  // Gate: Check if project has unanswered blocking questions
  try {
    if (await hasBlockingQuestions(projectId)) {
      logger.info('[Orchestrator] Project has blocking questions, skipping', { projectId });
      return null;
    }
  } catch (error) {
    logger.warn('[Orchestrator] Failed to check blocking questions', {
      projectId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // Get ALL PRDs for the project (a project can have multiple named PRDs)
  // Only include approved PRDs and mini-PRDs (which auto-approve since they're user-initiated)
  const prdResults = await db
    .select({ id: prds.id, status: prds.status, isMiniPrd: prds.isMiniPrd })
    .from(prds)
    .where(eq(prds.projectId, projectId));

  if (prdResults.length === 0) {
    return null;
  }

  // Filter to approved PRDs + mini-PRDs (auto-approved)
  const eligiblePrdIds = prdResults
    .filter(p => p.status === 'approved' || p.isMiniPrd)
    .map(p => p.id);

  if (eligiblePrdIds.length === 0) {
    return null; // No approved PRDs
  }

  // Get all stories across eligible PRDs, ordered by priority DESC, then storyId ASC
  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, eligiblePrdIds))
    .orderBy(desc(stories.priority), stories.storyId);

  // Create a map of storyId to status for dependency checking
  const storyStatusMap = new Map<string, string>();
  for (const story of allStories) {
    storyStatusMap.set(story.storyId, story.status);
  }

  // Get active runs to skip stories being worked on
  const activeRuns = await db
    .select({ storyId: runs.storyId })
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        inArray(runs.status, ['pending', 'running'])
      )
    );

  const activeStoryIds = new Set(activeRuns.map(r => r.storyId).filter(Boolean));

  // Get stories with recent failed runs to avoid tight retry loops (5-minute cooldown)
  // Use COALESCE to handle runs where completedAt is null (e.g., stalled jobs)
  const recentlyFailedRuns = await db
    .select({ storyId: runs.storyId })
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        eq(runs.status, 'failed'),
        sql`COALESCE(${runs.completedAt}, ${runs.createdAt}) > NOW() - INTERVAL '5 minutes'`
      )
    );

  const recentlyFailedStoryIds = new Set(recentlyFailedRuns.map(r => r.storyId).filter(Boolean));

  // Get stories with recent successful runs — cooldown to let PM evaluation complete
  // before the orchestrator re-picks the story (prevents race with async eval)
  const recentlySucceededRuns = await db
    .select({ storyId: runs.storyId })
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        eq(runs.status, 'success'),
        sql`COALESCE(${runs.completedAt}, ${runs.createdAt}) > NOW() - INTERVAL '2 minutes'`
      )
    );

  const recentlySucceededStoryIds = new Set(recentlySucceededRuns.map(r => r.storyId).filter(Boolean));

  // Get stories where the last 3 runs are ALL failures — stop retrying until manually resolved
  // Uses a window function to check only the most recent 3 runs per story, not all-time failures
  const repeatedlyFailedRuns = await db.execute(sql`
    SELECT story_id
    FROM (
      SELECT story_id, status,
             ROW_NUMBER() OVER (PARTITION BY story_id ORDER BY created_at DESC) as rn
      FROM runs
      WHERE project_id = ${projectId}
        AND story_id IS NOT NULL
    ) recent
    WHERE rn <= 3
    GROUP BY story_id
    HAVING COUNT(*) = 3 AND COUNT(*) FILTER (WHERE status = 'failed') = 3
  `);

  const repeatedlyFailedRows = (repeatedlyFailedRuns as unknown as { rows: Array<{ story_id: string }> }).rows
    ?? repeatedlyFailedRuns as unknown as Array<{ story_id: string }>;
  const permanentlyFailedStoryIds = new Set(
    Array.isArray(repeatedlyFailedRows) ? repeatedlyFailedRows.map(r => r.story_id) : []
  );

  // Find first eligible story
  for (const story of allStories) {
    // Skip done stories
    if (story.status === 'done') {
      continue;
    }

    // Skip blocked stories
    if (story.status === 'blocked') {
      continue;
    }

    // Skip stories that have hit PM validation failure limit (needs_revision loop)
    if ((story.validationFailures ?? 0) >= 3) {
      continue;
    }

    // Skip stories with active runs
    if (activeStoryIds.has(story.id) || activeStoryIds.has(story.storyId)) {
      continue;
    }

    // Skip stories with recent failed runs (cooldown to prevent tight retry loops)
    if (recentlyFailedStoryIds.has(story.id) || recentlyFailedStoryIds.has(story.storyId)) {
      continue;
    }

    // Skip stories with recent successful runs (let PM evaluation complete first)
    if (recentlySucceededStoryIds.has(story.id) || recentlySucceededStoryIds.has(story.storyId)) {
      continue;
    }

    // Skip stories that have failed 3+ times — needs manual intervention
    if (permanentlyFailedStoryIds.has(story.id) || permanentlyFailedStoryIds.has(story.storyId)) {
      continue;
    }

    // Check dependencies
    const deps = story.dependsOn ?? [];
    const allDepsDone = deps.every(depId => storyStatusMap.get(depId) === 'done');

    if (!allDepsDone) {
      continue;
    }

    // Check for required API keys/secrets before execution
    const storyDeps = scanStoryForDependencies(story);
    if (storyDeps.length > 0) {
      const projectSecrets = await getProjectSecretsMetadata(projectId);
      const secretKeys = new Set(projectSecrets.map(s => s.key));

      const missingSecrets = storyDeps.filter(dep => !secretKeys.has(dep.envVarName));

      if (missingSecrets.length > 0) {
        // Create blocking questions for missing secrets
        for (const dep of missingSecrets) {
          try {
            await createQuestion({
              projectId,
              storyId: story.id,
              question: `Please provide your ${dep.service} API key (${dep.envVarName})`,
              questionType: 'secret',
              context: `Story "${story.title}" requires ${dep.service} integration for: ${dep.description}. Detected in story ${dep.detectedIn}.`,
              secretKey: dep.envVarName,
              isBlocking: true,
              priority: 95,
              createdBy: 'pm_agent',
            });
          } catch (err) {
            // Question might already exist, that's OK
            logger.debug('[Orchestrator] Question creation skipped (may already exist)', {
              storyId: story.storyId,
              envVar: dep.envVarName,
              error: err,
            });
          }
        }

        logger.info('[Orchestrator] Story blocked - missing required API keys', {
          storyId: story.storyId,
          storyTitle: story.title,
          missing: missingSecrets.map(d => d.envVarName),
        });
        continue; // Skip to next story until secrets are provided
      }
    }

    // This story is eligible!
    const recommendedType = inferAgentTypeFromStory({
      title: story.title,
      description: story.description,
    });

    return {
      projectId,
      prdId: story.prdId,
      storyId: story.storyId,
      storyUuid: story.id,
      priority: story.priority,
      recommendedAgentType: recommendedType,
      pmFeedback: story.pmFeedback,
    };
  }

  return null;
}

/**
 * Assign an agent to work on a story
 */
async function assignAgentToWork(
  workItem: WorkItem,
  orchestration: ProjectOrchestration
): Promise<string> {
  const db = getDb();

  // 1. Select the best agent for this work
  const agent = await selectBestAgent(workItem.projectId, workItem.storyUuid, workItem.recommendedAgentType);

  const agentType = agent?.type ?? 'backend_developer';
  const llmProvider = agent?.llmProvider ?? 'claude';

  // 2. Create the run record
  const insertResult = await db
    .insert(runs)
    .values({
      projectId: workItem.projectId,
      storyId: workItem.storyUuid,
      status: 'pending',
      agent: llmProvider,
      agentId: agent?.id,
      metadata: {
        autoQueued: true,
        orchestratorAssigned: true,
        recommendedAgentType: workItem.recommendedAgentType,
        actualAgentType: agentType,
        pmFeedback: workItem.pmFeedback,
        priority: workItem.priority,
      },
    })
    .returning();

  const newRun = insertResult[0];
  if (!newRun) {
    throw new Error('Failed to create run record');
  }

  // 3. Create work assignment record
  if (agent) {
    await db.insert(agentWorkAssignments).values({
      agentId: agent.id,
      projectId: workItem.projectId,
      storyId: workItem.storyUuid,
      runId: newRun.id,
      status: 'assigned',
    });
  }

  // 4. Update orchestration state
  await db
    .update(projectOrchestration)
    .set({
      activeRunCount: sql`${projectOrchestration.activeRunCount} + 1`,
      currentRunId: newRun.id,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.id, orchestration.id));

  // 5. Enqueue the job
  await enqueueRunJob({
    runId: newRun.id,
    projectId: workItem.projectId,
    storyId: workItem.storyUuid,
    agent: llmProvider,
  });

  // 6. Log the event
  await logHealthEvent('work_picked', {
    runId: newRun.id,
    projectId: workItem.projectId,
    storyId: workItem.storyId,
    priority: workItem.priority,
    agentType,
    hasPmFeedback: !!workItem.pmFeedback?.length,
  });

  totalWorkAssigned++;

  logger.info('[Orchestrator] Assigned work', {
    runId: newRun.id,
    storyId: workItem.storyId,
    agentType,
    priority: workItem.priority,
  });

  return newRun.id;
}

/**
 * Select the best agent for a story
 */
async function selectBestAgent(
  projectId: string,
  _storyId: string,
  recommendedType: string
): Promise<Agent | null> {
  const db = getDb();

  // Get all active agents assigned to this project
  const assignments = await db
    .select({
      agent: agents,
    })
    .from(projectAgents)
    .innerJoin(agents, eq(projectAgents.agentId, agents.id))
    .where(
      and(
        eq(projectAgents.projectId, projectId),
        eq(projectAgents.isActive, true),
        eq(agents.status, 'active')
      )
    );

  if (assignments.length === 0) {
    return null;
  }

  // Try to find agent of recommended type
  const matchingAgent = assignments.find(a => a.agent.type === recommendedType);
  if (matchingAgent) {
    return matchingAgent.agent;
  }

  // Fallback to backend_developer
  const backendAgent = assignments.find(a => a.agent.type === 'backend_developer');
  if (backendAgent) {
    return backendAgent.agent;
  }

  // Return any available agent
  return assignments[0]?.agent ?? null;
}

/**
 * Check if a project is complete (all stories done)
 */
async function checkProjectCompletion(projectId: string): Promise<void> {
  const db = getDb();

  // Get ALL PRDs for the project
  const prdResults = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId));

  if (prdResults.length === 0) return;

  const prdIds = prdResults.map(p => p.id);

  // Check if any stories across ALL PRDs are not done
  const pendingStories = await db
    .select({ id: stories.id })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        ne(stories.status, 'done')
      )
    )
    .limit(1);

  if (pendingStories.length === 0) {
    // All stories across all PRDs are done!
    await db
      .update(projectOrchestration)
      .set({
        status: 'completed',
        updatedAt: new Date(),
      })
      .where(eq(projectOrchestration.projectId, projectId));

    logger.info('[Orchestrator] Project completed - all PRDs done', { projectId });
  }
}

/**
 * Activate orchestration for a project
 */
export async function activateProject(projectId: string): Promise<ProjectOrchestration> {
  const db = getDb();

  // Use upsert to avoid race conditions when multiple stories are created concurrently
  const result = await db
    .insert(projectOrchestration)
    .values({
      projectId,
      status: 'active',
      maxConcurrentRuns: 1,
      activeRunCount: 0,
    })
    .onConflictDoUpdate({
      target: projectOrchestration.projectId,
      set: {
        status: 'active',
        pausedReason: null,
        updatedAt: new Date(),
      },
    })
    .returning();

  const record = result[0];
  if (!record) {
    throw new Error('Failed to activate project orchestration');
  }

  logger.info('[Orchestrator] Project activated', { projectId });
  return record;
}

/**
 * Pause orchestration for a project
 */
export async function pauseProject(projectId: string, reason?: string): Promise<ProjectOrchestration | null> {
  const db = getDb();

  const [updated] = await db
    .update(projectOrchestration)
    .set({
      status: 'paused',
      pausedReason: reason ?? null,
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, projectId))
    .returning();

  if (updated) {
    logger.info('[Orchestrator] Project paused', { projectId, reason });
  }

  return updated ?? null;
}

/**
 * Get orchestration state for a project
 */
export async function getProjectOrchestrationState(projectId: string): Promise<ProjectOrchestration | null> {
  const db = getDb();

  const [result] = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  return result ?? null;
}

/**
 * Decrement active run count when a run completes
 */
export async function decrementActiveRunCount(projectId: string): Promise<void> {
  const db = getDb();

  await db
    .update(projectOrchestration)
    .set({
      activeRunCount: sql`GREATEST(${projectOrchestration.activeRunCount} - 1, 0)`,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(projectOrchestration.projectId, projectId));
}

/**
 * Update work assignment status
 */
export async function updateWorkAssignment(
  runId: string,
  status: 'working' | 'completed' | 'failed'
): Promise<void> {
  const db = getDb();

  const updates: Record<string, unknown> = { status };

  if (status === 'working') {
    updates.startedAt = new Date();
  } else {
    updates.completedAt = new Date();
  }

  await db
    .update(agentWorkAssignments)
    .set(updates)
    .where(eq(agentWorkAssignments.runId, runId));
}

/**
 * Resume all paused projects for an organization
 * Called when valid credentials are uploaded
 */
export async function resumePausedProjectsForOrg(orgId: string): Promise<number> {
  const db = getDb();

  // Import projects table dynamically to avoid circular import
  const { projects } = await import('../db/schema/index.js');

  // Find all projects for this org
  const orgProjects = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.orgId, orgId));

  if (orgProjects.length === 0) {
    return 0;
  }

  const projectIds = orgProjects.map(p => p.id);

  // Resume all paused orchestrations for these projects
  const result = await db
    .update(projectOrchestration)
    .set({
      status: 'active',
      pausedReason: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(projectOrchestration.projectId, projectIds),
        eq(projectOrchestration.status, 'paused')
      )
    )
    .returning();

  if (result.length > 0) {
    logger.info('[Orchestrator] Resumed paused projects for org', {
      orgId,
      resumedCount: result.length,
      projectIds: result.map(r => r.projectId),
    });
  }

  return result.length;
}

/**
 * Warnings check cycle - runs every warningsCheckIntervalMs
 * Checks for system issues and attempts auto-remediation
 */
async function warningsCheckCycle(): Promise<void> {
  if (!isRunning) return;

  try {
    // Get all unique org IDs from active projects
    const db = getDb();
    const { projects } = await import('../db/schema/index.js');

    const orgIds = await db
      .selectDistinct({ orgId: projects.orgId })
      .from(projects)
      .where(eq(projects.status, 'active'));

    // Check warnings for each org
    for (const { orgId } of orgIds) {
      try {
        const summary = await getSystemWarnings(orgId);
        cachedWarningsSummary.set(orgId, summary);

        // Log warnings if any
        if (summary.criticalCount > 0) {
          logger.warn('[Orchestrator] Critical warnings detected', {
            orgId,
            criticalCount: summary.criticalCount,
            totalWarnings: summary.totalWarnings,
          });

          // Attempt auto-remediation for critical issues
          if (config.autoRemediate) {
            await autoRemediateWarnings(orgId, summary);
          }
        } else if (summary.warningCount > 0) {
          logger.info('[Orchestrator] Warnings detected', {
            orgId,
            warningCount: summary.warningCount,
          });

          // Attempt auto-remediation for warnings too
          if (config.autoRemediate) {
            await autoRemediateWarnings(orgId, summary);
          }
        }
      } catch (error) {
        logger.error('[Orchestrator] Error checking warnings for org', {
          orgId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } catch (error) {
    logger.error('[Orchestrator] Warnings check cycle error', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Auto-remediate warnings that can be fixed automatically
 */
async function autoRemediateWarnings(
  orgId: string,
  summary: SystemWarningsSummary
): Promise<void> {
  for (const warning of summary.warnings) {
    try {
      const remediated = await attemptAutoRemediation(warning);
      if (remediated) {
        totalRemediationsAttempted++;
        logger.info('[Orchestrator] Auto-remediated warning', {
          warningId: warning.id,
          warningType: warning.type,
          orgId,
        });

        await logHealthEvent('auto_remediation_succeeded', {
          orgId,
          warningId: warning.id,
          warningType: warning.type,
          entityType: warning.affectedEntity.type,
          entityId: warning.affectedEntity.id,
        });
      }
    } catch (error) {
      logger.error('[Orchestrator] Auto-remediation failed', {
        warningId: warning.id,
        warningType: warning.type,
        error: error instanceof Error ? error.message : String(error),
      });

      await logHealthEvent('auto_remediation_failed', {
        orgId,
        warningId: warning.id,
        warningType: warning.type,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

/**
 * Attempt to auto-remediate a specific warning
 * Returns true if remediation was successful or attempted
 */
async function attemptAutoRemediation(warning: SystemWarning): Promise<boolean> {
  switch (warning.type) {
    case 'stuck_run': {
      // Recover stuck runs automatically
      const runId = warning.affectedEntity.id;
      const result = await recoverStuckRun(runId);
      return result.success;
    }

    case 'orchestration_paused': {
      // Check if the pause reason was credentials - if credentials are now valid, resume
      const projectId = warning.affectedEntity.id;
      const pausedReason = warning.metadata.pausedReason as string | undefined;

      // Only auto-resume if paused due to credentials and we can verify credentials are now valid
      if (pausedReason?.includes('credential') || pausedReason?.includes('Credential')) {
        // The resumePausedProjectsForOrg handles this when credentials are uploaded
        // For now, just log - actual resume happens via credential upload flow
        logger.info('[Orchestrator] Paused project detected, waiting for credential refresh', {
          projectId,
          pausedReason,
        });
        return false;
      }

      return false;
    }

    case 'credential_expired':
    case 'credential_expiring': {
      // Cannot auto-remediate - requires user action
      // But we can pause affected projects to prevent failed runs
      const orgId = warning.affectedEntity.id;

      if (warning.type === 'credential_expired') {
        await pauseProjectsForOrg(orgId, 'Claude credentials expired - please refresh in Settings');
        return true; // Pausing is a form of remediation
      }
      return false;
    }

    case 'blocked_story':
    case 'no_agents_assigned':
    case 'github_access_denied':
    case 'project_stalled': {
      // Cannot auto-remediate - requires user action
      return false;
    }

    default:
      return false;
  }
}

/**
 * Pause all projects for an organization (e.g., when credentials expire)
 */
async function pauseProjectsForOrg(orgId: string, reason: string): Promise<number> {
  const db = getDb();
  const { projects } = await import('../db/schema/index.js');

  // Find all active projects for this org
  const orgProjects = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.orgId, orgId));

  if (orgProjects.length === 0) {
    return 0;
  }

  const projectIds = orgProjects.map(p => p.id);

  // Pause all active orchestrations for these projects
  const result = await db
    .update(projectOrchestration)
    .set({
      status: 'paused',
      pausedReason: reason,
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(projectOrchestration.projectId, projectIds),
        eq(projectOrchestration.status, 'active')
      )
    )
    .returning();

  if (result.length > 0) {
    logger.warn('[Orchestrator] Paused projects due to issue', {
      orgId,
      pausedCount: result.length,
      reason,
    });

    await logHealthEvent('projects_auto_paused', {
      orgId,
      pausedCount: result.length,
      reason,
      projectIds: result.map(r => r.projectId),
    });
  }

  return result.length;
}

/**
 * Get cached warnings summary for an org
 * Used by API endpoints to get quick access without re-querying
 */
export function getCachedWarnings(orgId: string): SystemWarningsSummary | null {
  return cachedWarningsSummary.get(orgId) ?? null;
}

/**
 * Get warnings for an org (fetches fresh if not cached or stale)
 */
export async function getWarningsForOrg(orgId: string): Promise<SystemWarningsSummary> {
  const cached = cachedWarningsSummary.get(orgId);

  // Return cached if less than 30 seconds old
  if (cached && Date.now() - cached.lastCheckedAt.getTime() < 30000) {
    return cached;
  }

  // Fetch fresh
  const fresh = await getSystemWarnings(orgId);
  cachedWarningsSummary.set(orgId, fresh);
  return fresh;
}
