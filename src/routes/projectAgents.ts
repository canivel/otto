/**
 * Project Agents routes
 * Handles agent assignment to projects API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  getProjectAgents,
  assignAgentToProject,
  updateAgentAssignment,
  removeAgentFromProject,
  analyzeAndAssignAgents,
  type AssignAgentData,
  type UpdateAssignmentData,
  type AuditContext,
} from '../services/projectAgentService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import { getCurrentPrd } from '../services/prdService.js';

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
 * Middleware to verify project exists and belongs to org
 */
async function verifyProjectAccess(
  req: Request,
  res: Response,
  next: () => void
): Promise<void> {
  const orgReq = req as OrgContextRequest;
  const { projectId } = req.params;

  if (!projectId) {
    res.status(400).json({ error: 'ValidationError', message: 'Project ID is required' });
    return;
  }

  const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
  if (!project) {
    res.status(404).json({ error: 'NotFound', message: 'Project not found' });
    return;
  }

  // Store project on request for handlers
  (req as OrgContextRequest & { project: typeof project }).project = project;
  next();
}

/**
 * GET /api/projects/:projectId/agents
 * List all agents assigned to the project
 */
async function listProjectAgentsHandler(req: Request, res: Response): Promise<void> {
  try {
    const { projectId } = req.params;

    const result = await getProjectAgents({
      projectId: projectId!,
      includeAgent: true,
    });

    res.status(200).json({
      assignments: result.map((pa) => ({
        id: pa.id,
        projectId: pa.projectId,
        agentId: pa.agentId,
        role: pa.role,
        isActive: pa.isActive,
        assignedAt: pa.assignedAt,
        agent: pa.agent
          ? {
              id: pa.agent.id,
              name: pa.agent.name,
              type: pa.agent.type,
              description: pa.agent.description,
              status: pa.agent.status,
              capabilities: pa.agent.capabilities,
            }
          : null,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list project agents';
    res.status(500).json({ error: 'ListProjectAgentsFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/agents
 * Assign an agent to the project
 * Body: { agentId, role? }
 */
async function assignAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    const { agentId, role } = req.body;

    if (!agentId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Agent ID is required',
      });
      return;
    }

    // Validate role if provided
    if (role && !['lead', 'primary', 'secondary', 'reviewer'].includes(role)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Role must be one of: lead, primary, secondary, reviewer',
      });
      return;
    }

    const data: AssignAgentData = {
      projectId: projectId!,
      agentId,
    };
    if (role) data.role = role;

    const assignment = await assignAgentToProject(data, buildAuditContext(orgReq));

    res.status(201).json({
      assignment: {
        id: assignment.id,
        projectId: assignment.projectId,
        agentId: assignment.agentId,
        role: assignment.role,
        isActive: assignment.isActive,
        assignedAt: assignment.assignedAt,
      },
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'DUPLICATE_ASSIGNMENT') {
      res.status(409).json({
        error: 'DuplicateAssignment',
        message: 'Agent is already assigned to this project',
      });
      return;
    }

    if (err.code === 'AGENT_NOT_FOUND') {
      res.status(404).json({
        error: 'AgentNotFound',
        message: 'Agent not found or not in your organization',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to assign agent';
    res.status(500).json({ error: 'AssignAgentFailed', message });
  }
}

/**
 * PATCH /api/projects/:projectId/agents/:agentId
 * Update an agent assignment
 * Body: { role?, isActive? }
 */
async function updateAssignmentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, agentId } = req.params;
    const { role, isActive } = req.body;

    if (!agentId) {
      res.status(400).json({ error: 'ValidationError', message: 'Agent ID is required' });
      return;
    }

    // Validate role if provided
    if (role !== undefined && !['lead', 'primary', 'secondary', 'reviewer'].includes(role)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Role must be one of: lead, primary, secondary, reviewer',
      });
      return;
    }

    // Validate isActive if provided
    if (isActive !== undefined && typeof isActive !== 'boolean') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'isActive must be a boolean',
      });
      return;
    }

    const data: UpdateAssignmentData = {};
    if (role !== undefined) data.role = role;
    if (isActive !== undefined) data.isActive = isActive;

    const assignment = await updateAgentAssignment(
      projectId!,
      agentId,
      data,
      buildAuditContext(orgReq)
    );

    res.status(200).json({
      assignment: {
        id: assignment.id,
        projectId: assignment.projectId,
        agentId: assignment.agentId,
        role: assignment.role,
        isActive: assignment.isActive,
        assignedAt: assignment.assignedAt,
      },
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Agent assignment not found',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to update assignment';
    res.status(500).json({ error: 'UpdateAssignmentFailed', message });
  }
}

/**
 * DELETE /api/projects/:projectId/agents/:agentId
 * Remove an agent from the project
 */
async function removeAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, agentId } = req.params;

    if (!agentId) {
      res.status(400).json({ error: 'ValidationError', message: 'Agent ID is required' });
      return;
    }

    const removed = await removeAgentFromProject(
      projectId!,
      agentId,
      buildAuditContext(orgReq)
    );

    if (!removed) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Agent assignment not found',
      });
      return;
    }

    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to remove agent';
    res.status(500).json({ error: 'RemoveAgentFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/agents/auto-assign
 * Automatically analyze PRD and assign appropriate agents
 */
async function autoAssignAgentsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    // Get the PRD for this project
    const prd = await getCurrentPrd(projectId!);
    if (!prd) {
      res.status(400).json({
        error: 'NoPrd',
        message: 'Project does not have a PRD. Generate a PRD first before auto-assigning agents.',
      });
      return;
    }

    // Build PRD content string for analysis
    const prdContent = JSON.stringify(prd.content);

    const assignments = await analyzeAndAssignAgents(
      projectId!,
      orgReq.org.id,
      prdContent,
      buildAuditContext(orgReq)
    );

    res.status(200).json({
      message: `Auto-assigned ${assignments.length} agents based on PRD analysis`,
      assignments: assignments.map((pa) => ({
        id: pa.id,
        projectId: pa.projectId,
        agentId: pa.agentId,
        role: pa.role,
        isActive: pa.isActive,
        assignedAt: pa.assignedAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to auto-assign agents';
    res.status(500).json({ error: 'AutoAssignFailed', message });
  }
}

// Wire up routes with middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void verifyProjectAccess(req, res, () => {
    void listProjectAgentsHandler(req, res);
  });
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void verifyProjectAccess(req, res, () => {
    void assignAgentHandler(req, res);
  });
});

router.patch('/:agentId', requireOrgContext, (req: Request, res: Response): void => {
  void verifyProjectAccess(req, res, () => {
    void updateAssignmentHandler(req, res);
  });
});

router.delete('/:agentId', requireOrgContext, (req: Request, res: Response): void => {
  void verifyProjectAccess(req, res, () => {
    void removeAgentHandler(req, res);
  });
});

router.post('/auto-assign', requireOrgContext, (req: Request, res: Response): void => {
  void verifyProjectAccess(req, res, () => {
    void autoAssignAgentsHandler(req, res);
  });
});

export { router as projectAgentsRouter };
