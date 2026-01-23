/**
 * Artifacts routes
 * Handles artifact management API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  getProjectArtifacts,
  getArtifactUrl,
  deleteArtifact,
} from '../services/storageService.js';

const router = Router({ mergeParams: true });

/**
 * GET /api/projects/:projectId/artifacts
 * List artifacts for a project
 * Query params: limit, offset, runId (optional)
 */
async function listArtifactsHandler(req: Request, res: Response): Promise<void> {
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

    const limit = Math.min(100, Math.max(1, parseInt(req.query['limit'] as string) || 50));
    const offset = Math.max(0, parseInt(req.query['offset'] as string) || 0);
    const runIdParam = req.query['runId'] as string | undefined;

    const options: { limit: number; offset: number; runId?: string } = { limit, offset };
    if (runIdParam) {
      options.runId = runIdParam;
    }

    const result = await getProjectArtifacts(projectId, org.id, options);

    res.status(200).json({
      artifacts: result.artifacts,
      total: result.total,
      limit,
      offset,
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to list artifacts';
    res.status(500).json({
      error: 'ListArtifactsFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/artifacts/:artifactId
 * Get artifact details including presigned download URL
 */
async function getArtifactHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { artifactId } = req.params;

    if (!artifactId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Artifact ID is required',
      });
      return;
    }

    // Get presigned URL with 1 hour expiry
    const url = await getArtifactUrl(artifactId, org.id, 3600);

    res.status(200).json({
      downloadUrl: url,
      expiresIn: 3600,
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Artifact not found',
      });
      return;
    }

    if (err.code === 'FORBIDDEN') {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Access denied: artifact belongs to a different organization',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to get artifact';
    res.status(500).json({
      error: 'GetArtifactFailed',
      message,
    });
  }
}

/**
 * DELETE /api/projects/:projectId/artifacts/:artifactId
 * Delete an artifact (admin only)
 */
async function deleteArtifactHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org, membership } = orgReq;
    const { artifactId } = req.params;

    if (!artifactId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Artifact ID is required',
      });
      return;
    }

    // Only admins and owners can delete artifacts
    if (membership.role !== 'admin' && membership.role !== 'owner') {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Only admins and owners can delete artifacts',
      });
      return;
    }

    await deleteArtifact(artifactId, org.id);

    res.status(204).send();
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Artifact not found',
      });
      return;
    }

    if (err.code === 'FORBIDDEN') {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Access denied: artifact belongs to a different organization',
      });
      return;
    }

    const message = error instanceof Error ? error.message : 'Failed to delete artifact';
    res.status(500).json({
      error: 'DeleteArtifactFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listArtifactsHandler(req, res);
});

router.get('/:artifactId', requireOrgContext, (req: Request, res: Response): void => {
  void getArtifactHandler(req, res);
});

router.delete('/:artifactId', requireOrgContext, (req: Request, res: Response): void => {
  void deleteArtifactHandler(req, res);
});

export { router as artifactsRouter };
