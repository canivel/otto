/**
 * Agents routes
 * Handles agent pool management API endpoints for organizations
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  listAgentsByOrg,
  getAgentByIdInOrg,
  createAgent,
  updateAgent,
  archiveAgent,
  createDefaultAgentSet,
  type CreateAgentData,
  type UpdateAgentData,
  type AuditContext,
} from '../services/agentService.js';

const router = Router();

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
 * GET /api/organizations/:orgId/agents
 * List all agents in the organization's pool
 */
async function listAgentsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { type, status, limit, offset } = req.query;

    const result = await listAgentsByOrg({
      orgId: org.id,
      type: type as string | undefined,
      status: status as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list agents';
    res.status(500).json({ error: 'ListAgentsFailed', message });
  }
}

/**
 * GET /api/organizations/:orgId/agents/:agentId
 * Get a specific agent by ID
 */
async function getAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { agentId } = req.params;

    if (!agentId) {
      res.status(400).json({ error: 'ValidationError', message: 'Agent ID is required' });
      return;
    }

    const agent = await getAgentByIdInOrg(agentId, org.id);

    if (!agent) {
      res.status(404).json({ error: 'NotFound', message: 'Agent not found' });
      return;
    }

    res.status(200).json(agent);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get agent';
    res.status(500).json({ error: 'GetAgentFailed', message });
  }
}

/**
 * POST /api/organizations/:orgId/agents
 * Create a new agent in the organization's pool
 */
async function createAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    const { name, type, description, llmProvider, systemPrompt, capabilities, config } = req.body;

    if (!name || !type) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Name and type are required',
      });
      return;
    }

    const data: CreateAgentData = {
      orgId: org.id,
      name,
      type,
      description,
      llmProvider,
      systemPrompt,
      capabilities,
      config,
    };

    const agent = await createAgent(data, buildAuditContext(orgReq));

    res.status(201).json(agent);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create agent';
    res.status(500).json({ error: 'CreateAgentFailed', message });
  }
}

/**
 * PATCH /api/organizations/:orgId/agents/:agentId
 * Update an existing agent
 */
async function updateAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { agentId } = req.params;

    if (!agentId) {
      res.status(400).json({ error: 'ValidationError', message: 'Agent ID is required' });
      return;
    }

    const { name, description, llmProvider, systemPrompt, capabilities, status, config } = req.body;

    const data: UpdateAgentData = {};
    if (name !== undefined) data.name = name;
    if (description !== undefined) data.description = description;
    if (llmProvider !== undefined) data.llmProvider = llmProvider;
    if (systemPrompt !== undefined) data.systemPrompt = systemPrompt;
    if (capabilities !== undefined) data.capabilities = capabilities;
    if (status !== undefined) data.status = status;
    if (config !== undefined) data.config = config;

    const agent = await updateAgent(agentId, data, buildAuditContext(orgReq));

    res.status(200).json(agent);
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NotFound', message: 'Agent not found' });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to update agent';
    res.status(500).json({ error: 'UpdateAgentFailed', message });
  }
}

/**
 * DELETE /api/organizations/:orgId/agents/:agentId
 * Archive (soft delete) an agent
 */
async function deleteAgentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { agentId } = req.params;

    if (!agentId) {
      res.status(400).json({ error: 'ValidationError', message: 'Agent ID is required' });
      return;
    }

    const deleted = await archiveAgent(agentId, buildAuditContext(orgReq));

    if (!deleted) {
      res.status(404).json({ error: 'NotFound', message: 'Agent not found' });
      return;
    }

    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete agent';
    res.status(500).json({ error: 'DeleteAgentFailed', message });
  }
}

/**
 * POST /api/organizations/:orgId/agents/initialize
 * Initialize default agents for the organization
 */
async function initializeAgentsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    const agents = await createDefaultAgentSet(org.id, buildAuditContext(orgReq));

    res.status(201).json({
      message: 'Default agents created',
      agents,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to initialize agents';
    res.status(500).json({ error: 'InitializeAgentsFailed', message });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listAgentsHandler(req, res);
});

router.get('/:agentId', requireOrgContext, (req: Request, res: Response): void => {
  void getAgentHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createAgentHandler(req, res);
});

router.patch('/:agentId', requireOrgContext, (req: Request, res: Response): void => {
  void updateAgentHandler(req, res);
});

router.delete('/:agentId', requireOrgContext, (req: Request, res: Response): void => {
  void deleteAgentHandler(req, res);
});

router.post('/initialize', requireOrgContext, (req: Request, res: Response): void => {
  void initializeAgentsHandler(req, res);
});

export { router as agentsRouter };
