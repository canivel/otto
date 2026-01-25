/**
 * Agent Context routes
 * Handles organization context management API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  listContextByOrg,
  getContextByIdInOrg,
  createContext,
  updateContext,
  deleteContext,
  createDefaultContextSet,
  type CreateContextData,
  type UpdateContextData,
  type AuditContext,
} from '../services/agentContextService.js';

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
 * GET /api/organizations/:orgId/context
 * List all context for the organization
 */
async function listContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { type, limit, offset } = req.query;

    const result = await listContextByOrg({
      orgId: org.id,
      type: type as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list context';
    res.status(500).json({ error: 'ListContextFailed', message });
  }
}

/**
 * GET /api/organizations/:orgId/context/:contextId
 * Get a specific context by ID
 */
async function getContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { contextId } = req.params;

    if (!contextId) {
      res.status(400).json({ error: 'ValidationError', message: 'Context ID is required' });
      return;
    }

    const context = await getContextByIdInOrg(contextId, org.id);

    if (!context) {
      res.status(404).json({ error: 'NotFound', message: 'Context not found' });
      return;
    }

    res.status(200).json(context);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get context';
    res.status(500).json({ error: 'GetContextFailed', message });
  }
}

/**
 * POST /api/organizations/:orgId/context
 * Create a new context
 */
async function createContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    const { type, name, content, metadata } = req.body;

    if (!type || !name || !content) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Type, name, and content are required',
      });
      return;
    }

    const data: CreateContextData = {
      orgId: org.id,
      type,
      name,
      content,
      metadata,
    };

    const context = await createContext(data, buildAuditContext(orgReq));

    res.status(201).json(context);
  } catch (error) {
    const err = error as Error & { code?: string };

    // Handle unique constraint violation
    if (err.code === '23505') {
      res.status(409).json({
        error: 'DuplicateContext',
        message: 'Context with this type and name already exists',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to create context';
    res.status(500).json({ error: 'CreateContextFailed', message });
  }
}

/**
 * PATCH /api/organizations/:orgId/context/:contextId
 * Update an existing context
 */
async function updateContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { contextId } = req.params;

    if (!contextId) {
      res.status(400).json({ error: 'ValidationError', message: 'Context ID is required' });
      return;
    }

    const { name, content, metadata } = req.body;

    const data: UpdateContextData = {};
    if (name !== undefined) data.name = name;
    if (content !== undefined) data.content = content;
    if (metadata !== undefined) data.metadata = metadata;

    const context = await updateContext(contextId, data, buildAuditContext(orgReq));

    res.status(200).json(context);
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NotFound', message: 'Context not found' });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to update context';
    res.status(500).json({ error: 'UpdateContextFailed', message });
  }
}

/**
 * DELETE /api/organizations/:orgId/context/:contextId
 * Delete a context
 */
async function deleteContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { contextId } = req.params;

    if (!contextId) {
      res.status(400).json({ error: 'ValidationError', message: 'Context ID is required' });
      return;
    }

    const deleted = await deleteContext(contextId, buildAuditContext(orgReq));

    if (!deleted) {
      res.status(404).json({ error: 'NotFound', message: 'Context not found' });
      return;
    }

    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete context';
    res.status(500).json({ error: 'DeleteContextFailed', message });
  }
}

/**
 * POST /api/organizations/:orgId/context/initialize
 * Initialize default context for the organization
 */
async function initializeContextHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    const contexts = await createDefaultContextSet(org.id, buildAuditContext(orgReq));

    res.status(201).json({
      message: 'Default context created',
      contexts,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to initialize context';
    res.status(500).json({ error: 'InitializeContextFailed', message });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listContextHandler(req, res);
});

router.get('/:contextId', requireOrgContext, (req: Request, res: Response): void => {
  void getContextHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createContextHandler(req, res);
});

router.patch('/:contextId', requireOrgContext, (req: Request, res: Response): void => {
  void updateContextHandler(req, res);
});

router.delete('/:contextId', requireOrgContext, (req: Request, res: Response): void => {
  void deleteContextHandler(req, res);
});

router.post('/initialize', requireOrgContext, (req: Request, res: Response): void => {
  void initializeContextHandler(req, res);
});

export { router as agentContextRouter };
