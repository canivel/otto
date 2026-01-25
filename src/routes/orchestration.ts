/**
 * Orchestration Routes
 *
 * API endpoints for managing the autonomous orchestration system:
 * - Start/stop orchestrator
 * - Activate/pause projects
 * - Story priority management
 * - Agent workload visibility
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  getOrchestratorStatus,
  startOrchestrator,
  stopOrchestrator,
  activateProject,
  pauseProject,
  getProjectOrchestrationState,
  findNextWork,
} from '../services/orchestratorService.js';
import {
  updateStoryPriority,
  markAsCritical,
  markAsUrgent,
  getPrioritizedStories,
  autoPrioritizeProject,
  PRIORITY,
} from '../services/storyPriorityService.js';
import {
  getWorkloadSummary,
  getAllActiveWork,
  getAgentCapacity,
} from '../services/agentCapacityService.js';
import { getStoryValidationHistory } from '../services/pmValidationService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import { logger } from '../utils/logger.js';

const router = Router();

// ============================================
// ORCHESTRATOR STATUS
// ============================================

/**
 * GET /api/orchestration/status
 * Get the current orchestrator status
 */
async function getStatusHandler(_req: Request, res: Response): Promise<void> {
  try {
    const status = getOrchestratorStatus();
    res.json(status);
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error getting status', { error });
    res.status(500).json({ error: 'Failed to get orchestrator status' });
  }
}

/**
 * POST /api/orchestration/start
 * Start the orchestrator (admin only)
 */
async function startHandler(_req: Request, res: Response): Promise<void> {
  try {
    await startOrchestrator();
    const status = getOrchestratorStatus();
    res.json({ message: 'Orchestrator started', status });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error starting orchestrator', { error });
    res.status(500).json({ error: 'Failed to start orchestrator' });
  }
}

/**
 * POST /api/orchestration/stop
 * Stop the orchestrator (admin only)
 */
async function stopHandler(_req: Request, res: Response): Promise<void> {
  try {
    await stopOrchestrator();
    const status = getOrchestratorStatus();
    res.json({ message: 'Orchestrator stopped', status });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error stopping orchestrator', { error });
    res.status(500).json({ error: 'Failed to stop orchestrator' });
  }
}

// ============================================
// PROJECT ORCHESTRATION
// ============================================

/**
 * GET /api/orchestration/projects/:projectId/state
 * Get orchestration state for a project
 */
async function getProjectStateHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const projectId = req.params.projectId;

    if (!projectId) {
      res.status(400).json({ error: 'Project ID is required' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const state = await getProjectOrchestrationState(projectId);
    const nextWork = await findNextWork(projectId);

    res.json({
      state,
      nextWork,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error getting project state', { error });
    res.status(500).json({ error: 'Failed to get project orchestration state' });
  }
}

/**
 * POST /api/orchestration/projects/:projectId/activate
 * Activate orchestration for a project
 */
async function activateProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const projectId = req.params.projectId;

    if (!projectId) {
      res.status(400).json({ error: 'Project ID is required' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const orchestration = await activateProject(projectId);
    res.json({
      message: 'Project orchestration activated',
      orchestration,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error activating project', { error });
    res.status(500).json({ error: 'Failed to activate project orchestration' });
  }
}

/**
 * POST /api/orchestration/projects/:projectId/pause
 * Pause orchestration for a project
 */
async function pauseProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const projectId = req.params.projectId;
    const { reason } = req.body as { reason?: string };

    if (!projectId) {
      res.status(400).json({ error: 'Project ID is required' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const orchestration = await pauseProject(projectId, reason);
    res.json({
      message: 'Project orchestration paused',
      orchestration,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error pausing project', { error });
    res.status(500).json({ error: 'Failed to pause project orchestration' });
  }
}

// ============================================
// STORY PRIORITY MANAGEMENT
// ============================================

/**
 * PUT /api/orchestration/stories/:storyId/priority
 * Update story priority
 */
async function updatePriorityHandler(req: Request, res: Response): Promise<void> {
  try {
    const storyId = req.params.storyId;
    const { priority, reason } = req.body as { priority?: number; reason?: string };

    if (!storyId) {
      res.status(400).json({ error: 'Story ID is required' });
      return;
    }

    if (priority === undefined || typeof priority !== 'number' || priority < 0 || priority > 100) {
      res.status(400).json({ error: 'Invalid priority. Must be a number between 0 and 100.' });
      return;
    }

    const story = await updateStoryPriority(storyId, priority, reason);

    res.json({
      message: 'Story priority updated',
      story,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error updating story priority', { error });
    res.status(500).json({ error: 'Failed to update story priority' });
  }
}

/**
 * POST /api/orchestration/stories/:storyId/critical
 * Mark story as critical
 */
async function markCriticalHandler(req: Request, res: Response): Promise<void> {
  try {
    const storyId = req.params.storyId;
    const { reason } = req.body as { reason?: string };

    if (!storyId) {
      res.status(400).json({ error: 'Story ID is required' });
      return;
    }

    const story = await markAsCritical(storyId, reason || 'Marked as critical');

    res.json({
      message: 'Story marked as critical',
      story,
      priority: PRIORITY.CRITICAL,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error marking story as critical', { error });
    res.status(500).json({ error: 'Failed to mark story as critical' });
  }
}

/**
 * POST /api/orchestration/stories/:storyId/urgent
 * Mark story as urgent
 */
async function markUrgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const storyId = req.params.storyId;
    const { reason } = req.body as { reason?: string };

    if (!storyId) {
      res.status(400).json({ error: 'Story ID is required' });
      return;
    }

    const story = await markAsUrgent(storyId, reason || 'Marked as urgent');

    res.json({
      message: 'Story marked as urgent',
      story,
      priority: PRIORITY.HIGH,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error marking story as urgent', { error });
    res.status(500).json({ error: 'Failed to mark story as urgent' });
  }
}

/**
 * GET /api/orchestration/projects/:projectId/stories/prioritized
 * Get prioritized stories for a project
 */
async function getPrioritizedStoriesHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const projectId = req.params.projectId;
    const { includeCompleted, includeBlocked } = req.query;

    if (!projectId) {
      res.status(400).json({ error: 'Project ID is required' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const stories = await getPrioritizedStories(projectId, {
      includeCompleted: includeCompleted === 'true',
      includeBlocked: includeBlocked === 'true',
    });

    res.json({ stories });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error getting prioritized stories', { error });
    res.status(500).json({ error: 'Failed to get prioritized stories' });
  }
}

/**
 * POST /api/orchestration/projects/:projectId/auto-prioritize
 * Auto-prioritize all stories in a project
 */
async function autoPrioritizeHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const projectId = req.params.projectId;

    if (!projectId) {
      res.status(400).json({ error: 'Project ID is required' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const updated = await autoPrioritizeProject(projectId);

    res.json({
      message: `Auto-prioritized ${updated.length} stories`,
      storiesUpdated: updated.length,
    });
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error auto-prioritizing', { error });
    res.status(500).json({ error: 'Failed to auto-prioritize stories' });
  }
}

// ============================================
// STORY VALIDATION HISTORY
// ============================================

/**
 * GET /api/orchestration/stories/:storyId/validation
 * Get validation history for a story
 */
async function getValidationHistoryHandler(req: Request, res: Response): Promise<void> {
  try {
    const storyId = req.params.storyId;

    if (!storyId) {
      res.status(400).json({ error: 'Story ID is required' });
      return;
    }

    const history = await getStoryValidationHistory(storyId);
    res.json(history);
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error getting validation history', { error });
    res.status(500).json({ error: 'Failed to get validation history' });
  }
}

// ============================================
// AGENT WORKLOAD
// ============================================

/**
 * GET /api/orchestration/agents/workload
 * Get workload summary for the org
 */
async function getWorkloadHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const summary = await getWorkloadSummary(orgReq.org.id);

    // Convert Map to plain object for JSON
    const agentsByType: Record<string, { total: number; active: number }> = {};
    for (const [type, stats] of summary.agentsByType) {
      agentsByType[type] = stats;
    }

    res.json({
      ...summary,
      agentsByType,
    });
  } catch (error) {
    // If the table doesn't exist yet, return empty data
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes('relation') && errorMessage.includes('does not exist')) {
      res.json({
        totalAgents: 0,
        activeAgents: 0,
        idleAgents: 0,
        totalActiveRuns: 0,
        agentsByType: {},
      });
      return;
    }
    logger.error('[OrchestrationRoutes] Error getting workload', { error });
    res.status(500).json({ error: 'Failed to get workload summary' });
  }
}

/**
 * GET /api/orchestration/agents/active-work
 * Get all currently active work assignments
 */
async function getActiveWorkHandler(_req: Request, res: Response): Promise<void> {
  try {
    const activeWork = await getAllActiveWork();

    res.json({
      count: activeWork.length,
      work: activeWork.map((w) => ({
        assignmentId: w.assignment.id,
        agentId: w.assignment.agentId,
        agentName: w.agent.name,
        agentType: w.agent.type,
        projectId: w.assignment.projectId,
        storyId: w.assignment.storyId,
        runId: w.assignment.runId,
        status: w.assignment.status,
        runStatus: w.runStatus,
        assignedAt: w.assignment.assignedAt,
        startedAt: w.assignment.startedAt,
      })),
    });
  } catch (error) {
    // If the table doesn't exist yet, return empty data
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes('relation') && errorMessage.includes('does not exist')) {
      res.json({
        count: 0,
        work: [],
      });
      return;
    }
    logger.error('[OrchestrationRoutes] Error getting active work', { error });
    res.status(500).json({ error: 'Failed to get active work' });
  }
}

/**
 * GET /api/orchestration/agents/:agentId/capacity
 * Get capacity info for a specific agent
 */
async function getAgentCapacityHandler(req: Request, res: Response): Promise<void> {
  try {
    const agentId = req.params.agentId;

    if (!agentId) {
      res.status(400).json({ error: 'Agent ID is required' });
      return;
    }

    const capacity = await getAgentCapacity(agentId);

    if (!capacity) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }

    res.json(capacity);
  } catch (error) {
    logger.error('[OrchestrationRoutes] Error getting agent capacity', { error });
    res.status(500).json({ error: 'Failed to get agent capacity' });
  }
}

// ============================================
// PRIORITY LEVELS INFO
// ============================================

/**
 * GET /api/orchestration/priority-levels
 * Get available priority levels
 */
function getPriorityLevelsHandler(_req: Request, res: Response): void {
  res.json({
    levels: [
      { name: 'CRITICAL', value: PRIORITY.CRITICAL, description: 'Blockers, security issues' },
      { name: 'HIGH', value: PRIORITY.HIGH, description: 'Key features, customer-facing bugs' },
      { name: 'NORMAL', value: PRIORITY.NORMAL, description: 'Default priority' },
      { name: 'LOW', value: PRIORITY.LOW, description: 'Nice-to-haves, tech debt' },
      { name: 'BACKLOG', value: PRIORITY.BACKLOG, description: 'Future consideration' },
    ],
  });
}

// Register routes
router.get('/status', requireOrgContext, getStatusHandler);
router.post('/start', requireOrgContext, startHandler);
router.post('/stop', requireOrgContext, stopHandler);

router.get('/projects/:projectId/state', requireOrgContext, getProjectStateHandler);
router.post('/projects/:projectId/activate', requireOrgContext, activateProjectHandler);
router.post('/projects/:projectId/pause', requireOrgContext, pauseProjectHandler);
router.get('/projects/:projectId/stories/prioritized', requireOrgContext, getPrioritizedStoriesHandler);
router.post('/projects/:projectId/auto-prioritize', requireOrgContext, autoPrioritizeHandler);

router.put('/stories/:storyId/priority', requireOrgContext, updatePriorityHandler);
router.post('/stories/:storyId/critical', requireOrgContext, markCriticalHandler);
router.post('/stories/:storyId/urgent', requireOrgContext, markUrgentHandler);
router.get('/stories/:storyId/validation', requireOrgContext, getValidationHistoryHandler);

router.get('/agents/workload', requireOrgContext, getWorkloadHandler);
router.get('/agents/active-work', requireOrgContext, getActiveWorkHandler);
router.get('/agents/:agentId/capacity', requireOrgContext, getAgentCapacityHandler);

router.get('/priority-levels', requireOrgContext, getPriorityLevelsHandler);

export default router;
