/**
 * Project Secrets routes
 * API endpoints for managing encrypted project-level secrets
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  setProjectSecret,
  getProjectSecretsMetadata,
  deleteProjectSecret,
  getRequiredSecretsStatus,
} from '../services/projectSecretsService.js';

const router = Router({ mergeParams: true });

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
 * GET /api/projects/:projectId/secrets
 * List all secrets metadata (no values exposed)
 */
async function listSecretsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const secrets = await getProjectSecretsMetadata(projectId);
    res.json({ secrets });
  } catch (error) {
    console.error('[ProjectSecrets] Error listing secrets:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to list secrets' });
  }
}

/**
 * POST /api/projects/:projectId/secrets
 * Set a secret (create or update)
 */
async function setSecretHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const { key, value, description, isRequired } = req.body;

    if (!key || typeof key !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'key is required and must be a string' });
      return;
    }

    if (!value || typeof value !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'value is required and must be a string' });
      return;
    }

    // Validate key format (uppercase letters, digits, underscores)
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
      res.status(400).json({
        error: 'BadRequest',
        message: 'key must be uppercase letters, digits, and underscores (e.g., OPENWEATHER_API_KEY)',
      });
      return;
    }

    await setProjectSecret(
      projectId,
      key,
      value,
      typeof description === 'string' ? description : undefined,
      typeof isRequired === 'boolean' ? isRequired : undefined,
      'user'
    );

    res.status(201).json({ message: 'Secret saved', key });
  } catch (error) {
    console.error('[ProjectSecrets] Error setting secret:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to save secret' });
  }
}

/**
 * DELETE /api/projects/:projectId/secrets/:key
 * Delete a secret
 */
async function deleteSecretHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, key } = req.params;
    if (!projectId || !key) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or key' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const deleted = await deleteProjectSecret(projectId, key);
    if (!deleted) {
      res.status(404).json({ error: 'NotFound', message: 'Secret not found' });
      return;
    }

    res.json({ message: 'Secret deleted', key });
  } catch (error) {
    console.error('[ProjectSecrets] Error deleting secret:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to delete secret' });
  }
}

/**
 * GET /api/projects/:projectId/secrets/status
 * Get required secrets fulfillment status
 */
async function secretsStatusHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const status = await getRequiredSecretsStatus(projectId);
    res.json(status);
  } catch (error) {
    console.error('[ProjectSecrets] Error getting secrets status:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to get secrets status' });
  }
}

// Register routes
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listSecretsHandler(req, res);
});
router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void setSecretHandler(req, res);
});
router.delete('/:key', requireOrgContext, (req: Request, res: Response): void => {
  void deleteSecretHandler(req, res);
});
router.get('/status', requireOrgContext, (req: Request, res: Response): void => {
  void secretsStatusHandler(req, res);
});

export { router as projectSecretsRouter };
