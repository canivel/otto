/**
 * Feature Request routes
 * Handles feature request API endpoints nested under projects
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  createFeatureRequest,
  getFeatureRequestById,
  listFeatureRequests,
  updateFeatureRequestStatus,
  updateFeatureRequestPriority,
  deleteFeatureRequest,
  getFeatureRequestsWithStoryCounts,
  type AuditContext,
  type FeatureRequestFilters,
} from '../services/featureRequestService.js';
import { enqueueFeatureRequestJob } from '../queues/featureRequestQueue.js';
import { type FeatureRequest } from '../db/schema/index.js';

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
 * Verify project exists and belongs to the org
 */
async function verifyProject(
  projectId: string,
  orgId: string,
  res: Response
): Promise<boolean> {
  const project = await getProjectByIdInOrg(projectId, orgId);
  if (!project) {
    res.status(404).json({
      error: 'NotFound',
      message: 'Project not found',
    });
    return false;
  }
  return true;
}

/**
 * Format feature request for API response
 */
function formatFeatureRequest(fr: FeatureRequest): Record<string, unknown> {
  return {
    id: fr.id,
    projectId: fr.projectId,
    source: fr.source,
    githubIssueId: fr.githubIssueId,
    githubIssueNumber: fr.githubIssueNumber,
    githubIssueUrl: fr.githubIssueUrl,
    title: fr.title,
    description: fr.description,
    labels: fr.labels,
    milestone: fr.milestone,
    status: fr.status,
    miniPrdId: fr.miniPrdId,
    priority: fr.priority,
    submittedBy: fr.submittedBy,
    githubAuthor: fr.githubAuthor,
    createdAt: fr.createdAt,
    updatedAt: fr.updatedAt,
    processedAt: fr.processedAt,
    completedAt: fr.completedAt,
  };
}

/**
 * POST /api/projects/:projectId/feature-requests
 * Create a new feature request
 */
async function createFeatureRequestHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const body = req.body as Record<string, unknown>;

    // Validate required fields
    if (!body['title'] || typeof body['title'] !== 'string') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Title is required',
      });
      return;
    }

    const context = buildAuditContext(orgReq);

    const featureRequest = await createFeatureRequest(
      {
        projectId,
        title: body['title'],
        description: typeof body['description'] === 'string' ? body['description'] : undefined,
        labels: Array.isArray(body['labels']) ? body['labels'] : undefined,
        priority: typeof body['priority'] === 'number' ? body['priority'] : undefined,
        submittedBy: orgReq.user.id,
      },
      context
    );

    res.status(201).json({
      featureRequest: formatFeatureRequest(featureRequest),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create feature request';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/feature-requests
 * List feature requests for a project
 */
async function listFeatureRequestsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    // Parse query parameters
    const limit = typeof req.query['limit'] === 'string' ? parseInt(req.query['limit'], 10) : 20;
    const offset = typeof req.query['offset'] === 'string' ? parseInt(req.query['offset'], 10) : 0;

    const filters: FeatureRequestFilters = {};
    if (req.query['status']) {
      const statusStr = req.query['status'] as string;
      filters.status = statusStr.includes(',')
        ? statusStr.split(',') as FeatureRequest['status'][]
        : statusStr as FeatureRequest['status'];
    }
    if (req.query['source']) {
      filters.source = req.query['source'] as FeatureRequest['source'];
    }

    const includeStoryCounts = req.query['includeStoryCounts'] === 'true';

    if (includeStoryCounts) {
      const results = await getFeatureRequestsWithStoryCounts(projectId);
      res.status(200).json({
        featureRequests: results.map(fr => ({
          ...formatFeatureRequest(fr),
          storyCounts: fr.storyCounts,
        })),
        total: results.length,
      });
    } else {
      const result = await listFeatureRequests(projectId, {
        limit,
        offset,
        filters,
      });

      res.status(200).json({
        featureRequests: result.featureRequests.map(formatFeatureRequest),
        total: result.total,
        limit: result.limit,
        offset: result.offset,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list feature requests';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/feature-requests/:id
 * Get a single feature request
 */
async function getFeatureRequestHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID and Feature Request ID are required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const featureRequest = await getFeatureRequestById(id);

    if (!featureRequest || featureRequest.projectId !== projectId) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Feature request not found',
      });
      return;
    }

    res.status(200).json({
      featureRequest: formatFeatureRequest(featureRequest),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get feature request';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * PATCH /api/projects/:projectId/feature-requests/:id
 * Update a feature request
 */
async function updateFeatureRequestHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID and Feature Request ID are required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const body = req.body as Record<string, unknown>;
    const context = buildAuditContext(orgReq);

    let updatedFeatureRequest: FeatureRequest | null = null;

    // Handle priority update
    if (typeof body['priority'] === 'number') {
      updatedFeatureRequest = await updateFeatureRequestPriority(id, body['priority'], context);
    }

    // Handle status update
    if (typeof body['status'] === 'string') {
      const validStatuses = ['pending', 'processing', 'prd_generated', 'stories_created', 'in_progress', 'completed', 'rejected'];
      if (!validStatuses.includes(body['status'])) {
        res.status(400).json({
          error: 'ValidationError',
          message: `Invalid status. Must be one of: ${validStatuses.join(', ')}`,
        });
        return;
      }
      updatedFeatureRequest = await updateFeatureRequestStatus(
        id,
        body['status'] as FeatureRequest['status'],
        context
      );
    }

    if (!updatedFeatureRequest) {
      updatedFeatureRequest = await getFeatureRequestById(id);
    }

    if (!updatedFeatureRequest || updatedFeatureRequest.projectId !== projectId) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Feature request not found',
      });
      return;
    }

    res.status(200).json({
      featureRequest: formatFeatureRequest(updatedFeatureRequest),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update feature request';
    res.status(500).json({
      error: 'UpdateFailed',
      message,
    });
  }
}

/**
 * DELETE /api/projects/:projectId/feature-requests/:id
 * Delete (reject) a feature request
 */
async function deleteFeatureRequestHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID and Feature Request ID are required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const context = buildAuditContext(orgReq);
    const deleted = await deleteFeatureRequest(id, context);

    if (!deleted) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Feature request not found',
      });
      return;
    }

    res.status(200).json({
      message: 'Feature request rejected',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete feature request';
    res.status(500).json({
      error: 'DeleteFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/feature-requests/:id/process
 * Trigger processing of a feature request
 */
async function processFeatureRequestHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID and Feature Request ID are required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const featureRequest = await getFeatureRequestById(id);

    if (!featureRequest || featureRequest.projectId !== projectId) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Feature request not found',
      });
      return;
    }

    if (featureRequest.status !== 'pending') {
      res.status(400).json({
        error: 'InvalidState',
        message: `Cannot process feature request with status '${featureRequest.status}'. Must be 'pending'.`,
      });
      return;
    }

    // Enqueue the job
    const jobId = await enqueueFeatureRequestJob({
      featureRequestId: id,
      projectId,
      orgId: orgReq.org.id,
      userId: orgReq.user.id,
    });

    res.status(202).json({
      message: 'Feature request processing started',
      jobId,
      featureRequest: formatFeatureRequest(featureRequest),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to process feature request';
    res.status(500).json({
      error: 'ProcessFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createFeatureRequestHandler(req, res);
});

router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listFeatureRequestsHandler(req, res);
});

router.get('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void getFeatureRequestHandler(req, res);
});

router.patch('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void updateFeatureRequestHandler(req, res);
});

router.delete('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void deleteFeatureRequestHandler(req, res);
});

router.post('/:id/process', requireOrgContext, (req: Request, res: Response): void => {
  void processFeatureRequestHandler(req, res);
});

export { router as featureRequestsRouter };
