/**
 * PRD routes
 * Handles PRD CRUD API endpoints nested under projects
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  getCurrentPrd,
  getPrdByVersion,
  listPrdVersions,
  listProjectPrds,
  createOrUpdatePrd,
  getStoriesByPrdId,
  validatePrdContent,
  approvePrd,
  rejectPrd,
  type AuditContext,
  type PrdContent,
} from '../services/prdService.js';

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
 * GET /api/projects/:projectId/prd
 * Get the current (latest) PRD for a project
 */
async function getCurrentPrdHandler(req: Request, res: Response): Promise<void> {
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

    // Support ?name= query param to fetch a specific named PRD
    const prdName = typeof req.query.name === 'string' ? req.query.name : undefined;
    const prd = await getCurrentPrd(projectId, prdName);

    if (!prd) {
      res.status(404).json({
        error: 'NotFound',
        message: 'No PRD found for this project',
      });
      return;
    }

    // Get associated stories
    const stories = await getStoriesByPrdId(prd.id);

    res.status(200).json({
      prd: {
        id: prd.id,
        projectId: prd.projectId,
        name: prd.name,
        version: prd.version,
        content: prd.content,
        createdAt: prd.createdAt,
        updatedAt: prd.updatedAt,
      },
      stories: stories.map((s) => ({
        id: s.id,
        storyId: s.storyId,
        title: s.title,
        description: s.description,
        status: s.status,
        dependsOn: s.dependsOn,
        acceptanceCriteria: s.acceptanceCriteria,
        completedAt: s.completedAt,
        createdAt: s.createdAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get PRD';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/prd
 * Create or update PRD (increments version)
 * Body: PRD content in Otto format
 */
async function createOrUpdatePrdHandler(req: Request, res: Response): Promise<void> {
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

    // Validate PRD content
    const content = req.body as unknown;
    const validation = validatePrdContent(content);

    if (!validation.valid) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Invalid PRD structure',
        details: validation.errors,
      });
      return;
    }

    const prdContent = content as PrdContent;
    const context = buildAuditContext(orgReq);
    const prdName = typeof req.body.name === 'string' ? req.body.name : 'Main PRD';

    const { prd, stories } = await createOrUpdatePrd(projectId, prdContent, context, prdName);

    res.status(201).json({
      prd: {
        id: prd.id,
        projectId: prd.projectId,
        name: prd.name,
        version: prd.version,
        content: prd.content,
        createdAt: prd.createdAt,
        updatedAt: prd.updatedAt,
      },
      stories: stories.map((s) => ({
        id: s.id,
        storyId: s.storyId,
        title: s.title,
        description: s.description,
        status: s.status,
        dependsOn: s.dependsOn,
        acceptanceCriteria: s.acceptanceCriteria,
        completedAt: s.completedAt,
        createdAt: s.createdAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create/update PRD';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/prd/history
 * List all PRD versions for a project
 */
async function listPrdHistoryHandler(req: Request, res: Response): Promise<void> {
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

    const prdName = typeof req.query.name === 'string' ? req.query.name : undefined;
    const result = await listPrdVersions(projectId, prdName);

    res.status(200).json({
      versions: result.versions.map((v) => ({
        id: v.id,
        name: v.name,
        version: v.version,
        createdAt: v.createdAt,
      })),
      total: result.total,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list PRD history';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/prd/:version
 * Get a specific PRD version
 */
async function getPrdByVersionHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, version } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!version) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Version is required',
      });
      return;
    }

    const versionNum = parseInt(version, 10);
    if (isNaN(versionNum) || versionNum < 1) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Version must be a positive integer',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const prdName = typeof req.query.name === 'string' ? req.query.name : undefined;
    const prd = await getPrdByVersion(projectId, versionNum, prdName);

    if (!prd) {
      res.status(404).json({
        error: 'NotFound',
        message: `PRD version ${versionNum} not found`,
      });
      return;
    }

    // Get associated stories
    const stories = await getStoriesByPrdId(prd.id);

    res.status(200).json({
      prd: {
        id: prd.id,
        projectId: prd.projectId,
        name: prd.name,
        version: prd.version,
        content: prd.content,
        createdAt: prd.createdAt,
        updatedAt: prd.updatedAt,
      },
      stories: stories.map((s) => ({
        id: s.id,
        storyId: s.storyId,
        title: s.title,
        description: s.description,
        status: s.status,
        dependsOn: s.dependsOn,
        acceptanceCriteria: s.acceptanceCriteria,
        completedAt: s.completedAt,
        createdAt: s.createdAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get PRD version';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/prd/list
 * List all distinct PRDs for a project (latest version of each named PRD)
 */
async function listProjectPrdsHandler(req: Request, res: Response): Promise<void> {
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

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const prdList = await listProjectPrds(projectId);

    res.status(200).json({
      prds: prdList.map((p) => ({
        id: p.id,
        projectId: p.projectId,
        name: p.name,
        version: p.version,
        isMiniPrd: p.isMiniPrd,
        featureRequestId: p.featureRequestId,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list PRDs';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
// Note: These routes are mounted under /api/projects/:projectId/prd
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void getCurrentPrdHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createOrUpdatePrdHandler(req, res);
});

router.get('/list', requireOrgContext, (req: Request, res: Response): void => {
  void listProjectPrdsHandler(req, res);
});

router.get('/history', requireOrgContext, (req: Request, res: Response): void => {
  void listPrdHistoryHandler(req, res);
});

router.get('/:version', requireOrgContext, (req: Request, res: Response): void => {
  void getPrdByVersionHandler(req, res);
});

/**
 * POST /api/projects/:projectId/prd/:id/approve
 * Approve a PRD for execution
 */
router.post('/:id/approve', requireOrgContext, async (req: Request, res: Response): Promise<void> => {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or PRD id' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const prd = await approvePrd(id);
    res.status(200).json({ prd: { id: prd.id, status: prd.status, reviewedAt: prd.reviewedAt } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to approve PRD';
    res.status(400).json({ error: 'ApproveFailed', message });
  }
});

/**
 * POST /api/projects/:projectId/prd/:id/reject
 * Reject a PRD with review notes
 */
router.post('/:id/reject', requireOrgContext, async (req: Request, res: Response): Promise<void> => {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or PRD id' });
      return;
    }

    const { notes } = req.body;
    if (!notes || typeof notes !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'Rejection notes are required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const prd = await rejectPrd(id, notes);
    res.status(200).json({ prd: { id: prd.id, status: prd.status, reviewedAt: prd.reviewedAt, reviewNotes: prd.reviewNotes } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to reject PRD';
    res.status(400).json({ error: 'RejectFailed', message });
  }
});

export { router as prdsRouter };
