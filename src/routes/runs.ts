/**
 * Runs routes
 * Handles run API endpoints for starting and monitoring agent runs
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { runCreationRateLimiter } from '../middleware/rateLimiter.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  listRuns,
  getRunByIdInProject,
  createRun,
  cancelRun,
  getActiveRuns,
  isValidAgent,
  isValidRunStatus,
  type CreateRunData,
  type AuditContext,
  type AgentType,
  type RunStatus,
} from '../services/runService.js';
import { getRunLogs } from '../services/runLogService.js';
import { getActiveAssignmentsForProject } from '../services/agentCapacityService.js';

const router = Router({ mergeParams: true });

/**
 * Get client IP address from request
 */
function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0]?.trim();
  }
  return req.socket.remoteAddress;
}

/**
 * Build audit context from org context request
 */
function buildAuditContext(req: OrgContextRequest): AuditContext {
  const context: AuditContext = {
    userId: req.user.id,
    orgId: req.org.id,
  };
  const ipAddress = getClientIp(req);
  if (ipAddress) {
    context.ipAddress = ipAddress;
  }
  return context;
}

/**
 * GET /api/projects/:projectId/runs
 * List runs for a project with pagination
 * Query params: limit (default 20), offset (default 0), status (optional filter)
 */
async function listRunsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Parse pagination params
    const limit = Math.min(Math.max(parseInt(req.query['limit'] as string) || 20, 1), 100);
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);

    // Parse optional status filter
    const statusParam = req.query['status'] as string | undefined;
    let status: RunStatus | undefined;
    if (statusParam) {
      if (!isValidRunStatus(statusParam)) {
        res.status(400).json({
          error: 'ValidationError',
          message: 'Invalid status. Must be one of: pending, running, success, failed, cancelled',
        });
        return;
      }
      status = statusParam;
    }

    const result = await listRuns({
      projectId,
      limit,
      offset,
      status,
    });

    res.status(200).json({
      runs: result.runs.map((r) => ({
        id: r.id,
        projectId: r.projectId,
        storyId: r.storyId,
        status: r.status,
        agent: r.agent,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        durationMs: r.durationMs,
        tokensUsed: r.tokensUsed,
        cost: r.cost,
        commitSha: r.commitSha,
        errorMessage: r.errorMessage,
        metadata: r.metadata,
        createdAt: r.createdAt,
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.offset + result.runs.length < result.total,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list runs';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/runs
 * Start a new run
 * Body: { storyId?, agent? }
 * - If no storyId provided, automatically selects next open story
 * - If no agent provided, uses project's defaultAgent
 */
async function createRunHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    const { storyId, agent } = req.body as {
      storyId?: string;
      agent?: string;
    };

    // Validate agent if provided
    if (agent !== undefined && !isValidAgent(agent)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'agent must be either "claude" or "openai"',
      });
      return;
    }

    const runData: CreateRunData = {
      projectId,
    };
    if (storyId) runData.storyId = storyId;
    if (isValidAgent(agent)) runData.agent = agent;

    const context = buildAuditContext(orgReq);
    const defaultAgent = (project.defaultAgent ?? 'claude') as AgentType;
    const run = await createRun(runData, defaultAgent, context);

    res.status(201).json({
      run: {
        id: run.id,
        projectId: run.projectId,
        storyId: run.storyId,
        status: run.status,
        agent: run.agent,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        durationMs: run.durationMs,
        tokensUsed: run.tokensUsed,
        cost: run.cost,
        commitSha: run.commitSha,
        errorMessage: run.errorMessage,
        metadata: run.metadata,
        createdAt: run.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'NO_OPEN_STORIES') {
        res.status(400).json({
          error: 'NoOpenStories',
          message: error.message,
        });
        return;
      }
      if (errorWithCode.code === 'STORY_NOT_FOUND') {
        res.status(404).json({
          error: 'StoryNotFound',
          message: error.message,
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to create run';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/runs/:runId
 * Get run details by ID
 */
async function getRunHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId, runId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!runId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Run ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    const run = await getRunByIdInProject(runId, projectId);

    if (!run) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Run not found',
      });
      return;
    }

    res.status(200).json({
      run: {
        id: run.id,
        projectId: run.projectId,
        storyId: run.storyId,
        status: run.status,
        agent: run.agent,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        durationMs: run.durationMs,
        tokensUsed: run.tokensUsed,
        cost: run.cost,
        commitSha: run.commitSha,
        errorMessage: run.errorMessage,
        metadata: run.metadata,
        createdAt: run.createdAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get run';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/runs/active
 * Get currently running runs for a project
 * Returns runs with status 'running' and their associated story IDs
 * Also includes agent assignment info (which specialized agent is working on each story)
 */
async function getActiveRunsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Get both active runs and agent assignments
    const [activeRuns, agentAssignments] = await Promise.all([
      getActiveRuns(projectId),
      getActiveAssignmentsForProject(projectId),
    ]);

    // Build a map of storyId -> agent assignment for quick lookup
    const assignmentsByStory = new Map<string, {
      agentId: string;
      agentName: string;
      agentType: string;
      assignmentStatus: string;
    }>();
    for (const assignment of agentAssignments) {
      if (assignment.storyId) {
        assignmentsByStory.set(assignment.storyId, {
          agentId: assignment.agentId,
          agentName: assignment.agentName,
          agentType: assignment.agentType,
          assignmentStatus: assignment.status,
        });
      }
    }

    res.status(200).json({
      runs: activeRuns.map((r) => {
        const agentAssignment = r.storyId ? assignmentsByStory.get(r.storyId) : null;
        return {
          runId: r.runId,
          storyId: r.storyId,
          agent: r.agent, // LLM provider (claude/openai)
          status: r.status,
          startedAt: r.startedAt,
          lastHeartbeatAt: r.lastHeartbeatAt,
          podName: r.podName,
          // Agent assignment info (the specialized agent working on this)
          agentId: agentAssignment?.agentId ?? null,
          agentName: agentAssignment?.agentName ?? null,
          agentType: agentAssignment?.agentType ?? null,
          assignmentStatus: agentAssignment?.assignmentStatus ?? null,
        };
      }),
      // Also return all active agent assignments (for stories not yet in a run)
      assignments: agentAssignments.map((a) => ({
        agentId: a.agentId,
        agentName: a.agentName,
        agentType: a.agentType,
        storyId: a.storyId,
        runId: a.runId,
        status: a.status,
        startedAt: a.startedAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get active runs';
    res.status(500).json({
      error: 'GetActiveRunsFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listRunsHandler(req, res);
});

// Apply stricter rate limit (10/minute) for run creation
router.post('/', runCreationRateLimiter, requireOrgContext, (req: Request, res: Response): void => {
  void createRunHandler(req, res);
});

// Note: /active route MUST be defined BEFORE /:runId to avoid "active" being treated as a runId
router.get('/active', requireOrgContext, (req: Request, res: Response): void => {
  void getActiveRunsHandler(req, res);
});

router.get('/:runId', requireOrgContext, (req: Request, res: Response): void => {
  void getRunHandler(req, res);
});

/**
 * GET /api/projects/:projectId/runs/:runId/logs
 * Get run logs with pagination
 * Query params: limit (default 100), offset (default 0), order (asc|desc, default asc)
 */
async function getRunLogsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId, runId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!runId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Run ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Verify run exists and belongs to project
    const run = await getRunByIdInProject(runId, projectId);
    if (!run) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Run not found',
      });
      return;
    }

    // Parse pagination params
    const limit = Math.min(Math.max(parseInt(req.query['limit'] as string) || 100, 1), 1000);
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);
    const order = (req.query['order'] as string) === 'desc' ? 'desc' : 'asc';

    const result = await getRunLogs(runId, { limit, offset, order });

    res.status(200).json({
      logs: result.logs.map((l) => ({
        id: l.id,
        timestamp: l.timestamp.toISOString(),
        type: l.type,
        content: l.content,
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.hasMore,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get run logs';
    res.status(500).json({
      error: 'GetLogsFailed',
      message,
    });
  }
}

router.get('/:runId/logs', requireOrgContext, (req: Request, res: Response): void => {
  void getRunLogsHandler(req, res);
});

/**
 * POST /api/projects/:projectId/runs/:runId/cancel
 * Cancel a pending or running run
 */
async function cancelRunHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId, runId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!runId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Run ID is required',
      });
      return;
    }

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Verify run exists and belongs to project
    const existingRun = await getRunByIdInProject(runId, projectId);
    if (!existingRun) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Run not found',
      });
      return;
    }

    const context = buildAuditContext(orgReq);
    const cancelledRun = await cancelRun(runId, context);

    if (!cancelledRun) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Run not found',
      });
      return;
    }

    res.status(200).json({
      run: {
        id: cancelledRun.id,
        projectId: cancelledRun.projectId,
        storyId: cancelledRun.storyId,
        status: cancelledRun.status,
        agent: cancelledRun.agent,
        startedAt: cancelledRun.startedAt,
        completedAt: cancelledRun.completedAt,
        durationMs: cancelledRun.durationMs,
        tokensUsed: cancelledRun.tokensUsed,
        cost: cancelledRun.cost,
        commitSha: cancelledRun.commitSha,
        errorMessage: cancelledRun.errorMessage,
        metadata: cancelledRun.metadata,
        createdAt: cancelledRun.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'RUN_NOT_CANCELLABLE') {
        res.status(400).json({
          error: 'RunNotCancellable',
          message: error.message,
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to cancel run';
    res.status(500).json({
      error: 'CancelFailed',
      message,
    });
  }
}

router.post('/:runId/cancel', requireOrgContext, (req: Request, res: Response): void => {
  void cancelRunHandler(req, res);
});

export { router as runsRouter };
