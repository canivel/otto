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
import { logHealthEvent } from './healthMonitorService.js';
import { inferAgentTypeFromStory } from './agentService.js';
import { logger } from '../utils/logger.js';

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
}

const DEFAULT_CONFIG: OrchestratorConfig = {
  pollIntervalMs: 5000,
  maxConcurrentProjects: 10,
  autoStart: true,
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
let startedAt: Date | null = null;
let lastPollAt: Date | null = null;
let totalWorkAssigned = 0;
let config: OrchestratorConfig = { ...DEFAULT_CONFIG };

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

  logger.info('[Orchestrator] Starting autonomous orchestration loop', {
    pollIntervalMs: config.pollIntervalMs,
    maxConcurrentProjects: config.maxConcurrentProjects,
  });

  await logHealthEvent('orchestrator_started', {
    config: {
      pollIntervalMs: config.pollIntervalMs,
      maxConcurrentProjects: config.maxConcurrentProjects,
    },
  });

  // Start the main loop
  orchestratorInterval = setInterval(() => {
    void orchestrationCycle();
  }, config.pollIntervalMs);

  // Run immediately on start
  void orchestrationCycle();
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

  isRunning = false;

  await logHealthEvent('orchestrator_stopped', {
    totalWorkAssigned,
    runDurationMs: startedAt ? Date.now() - startedAt.getTime() : 0,
  });

  startedAt = null;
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
 * Main orchestration cycle - runs every pollIntervalMs
 */
async function orchestrationCycle(): Promise<void> {
  if (!isRunning) return;

  lastPollAt = new Date();

  try {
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

  // Get current PRD for the project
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

  // Get all stories for this PRD, ordered by priority DESC, then storyId ASC
  const allStories = await db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdId))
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

    // Skip stories with active runs
    if (activeStoryIds.has(story.id) || activeStoryIds.has(story.storyId)) {
      continue;
    }

    // Check dependencies
    const deps = story.dependsOn ?? [];
    const allDepsDone = deps.every(depId => storyStatusMap.get(depId) === 'done');

    if (!allDepsDone) {
      continue;
    }

    // This story is eligible!
    const recommendedType = inferAgentTypeFromStory({
      title: story.title,
      description: story.description,
    });

    return {
      projectId,
      prdId,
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

  // Get current PRD
  const prdResult = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  const prdId = prdResult[0]?.id;
  if (!prdId) return;

  // Check if any stories are not done
  const pendingStories = await db
    .select({ id: stories.id })
    .from(stories)
    .where(
      and(
        eq(stories.prdId, prdId),
        ne(stories.status, 'done')
      )
    )
    .limit(1);

  if (pendingStories.length === 0) {
    // All stories are done!
    await db
      .update(projectOrchestration)
      .set({
        status: 'completed',
        updatedAt: new Date(),
      })
      .where(eq(projectOrchestration.projectId, projectId));

    logger.info('[Orchestrator] Project completed', { projectId });
  }
}

/**
 * Activate orchestration for a project
 */
export async function activateProject(projectId: string): Promise<ProjectOrchestration> {
  const db = getDb();

  // Check if orchestration record exists
  const existing = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  if (existing.length > 0) {
    // Update existing record
    const updateResult = await db
      .update(projectOrchestration)
      .set({
        status: 'active',
        pausedReason: null,
        updatedAt: new Date(),
      })
      .where(eq(projectOrchestration.projectId, projectId))
      .returning();

    const updated = updateResult[0];
    if (!updated) {
      throw new Error('Failed to update project orchestration');
    }

    logger.info('[Orchestrator] Project activated', { projectId });
    return updated;
  } else {
    // Create new record
    const insertResult = await db
      .insert(projectOrchestration)
      .values({
        projectId,
        status: 'active',
        maxConcurrentRuns: 1,
        activeRunCount: 0,
      })
      .returning();

    const created = insertResult[0];
    if (!created) {
      throw new Error('Failed to create project orchestration');
    }

    logger.info('[Orchestrator] Project orchestration created and activated', { projectId });
    return created;
  }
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
