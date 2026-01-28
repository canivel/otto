/**
 * Deployment Providers API Routes
 * Organization-level provider management
 */

import { Router, Request, Response, NextFunction } from 'express';
import {
  addDeploymentProvider,
  getOrganizationProviders,
  testProviderCredentials,
  testCredentialsDirect,
  deleteDeploymentProvider,
  DuplicateProviderError,
  getProviderEnvVarMapping,
} from '../services/deploymentService.js';
import type { DeploymentProviderType } from '../db/schema/index.js';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';

const router = Router();

// Apply org context middleware to all routes
router.use(requireOrgContext);

/**
 * Get all deployment providers for an organization
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgReq = req as OrgContextRequest;
    const orgId = orgReq.org.id;
    const providers = await getOrganizationProviders(orgId);
    res.json({ providers });
  } catch (error) {
    next(error);
  }
});

/**
 * Add a new deployment provider
 */
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgReq = req as OrgContextRequest;
    const orgId = orgReq.org.id;
    const { provider, name, credentials, config, isDefault } = req.body;

    if (!provider || !name || !credentials) {
      res.status(400).json({ error: 'provider, name, and credentials are required' });
      return;
    }

    // Validate provider type
    const validProviders: DeploymentProviderType[] = [
      'vercel', 'railway', 'supabase', 'clerk',
      'aws_ecs', 'aws_lambda', 'aws_s3_cloudfront',
      'gcp_cloud_run', 'gcp_firebase',
      'azure_app_service', 'azure_static_web_apps',
    ];

    if (!validProviders.includes(provider)) {
      res.status(400).json({ error: `Invalid provider. Must be one of: ${validProviders.join(', ')}` });
      return;
    }

    const id = await addDeploymentProvider({
      orgId,
      provider,
      name,
      credentials,
      config,
      isDefault,
    });

    // Get the env var mapping for this provider
    const envVarMapping = getProviderEnvVarMapping(provider);
    const envVarsCreated = envVarMapping
      .filter(m => credentials[m.credentialKey])
      .map(m => m.envVarName);

    res.status(201).json({
      id,
      envVars: envVarsCreated,
      message: envVarsCreated.length > 0
        ? `Provider created. Environment variables available: ${envVarsCreated.join(', ')}`
        : 'Provider created.',
    });
  } catch (error) {
    if (error instanceof DuplicateProviderError) {
      res.status(409).json({ error: error.message });
      return;
    }
    next(error);
  }
});

/**
 * Test credentials directly (without creating a provider)
 */
router.post('/test', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { provider, credentials } = req.body;

    if (!provider || !credentials) {
      res.status(400).json({ error: 'provider and credentials are required' });
      return;
    }

    const result = await testCredentialsDirect(provider, credentials);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

/**
 * Test provider credentials (by existing provider ID)
 */
router.post('/:id/test', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params['id']!;
    const valid = await testProviderCredentials(id);
    res.json({ valid });
  } catch (error) {
    next(error);
  }
});

/**
 * Delete a deployment provider
 */
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params['id']!;
    const deleted = await deleteDeploymentProvider(id);

    if (deleted) {
      res.status(204).send();
    } else {
      res.status(404).json({ error: 'Provider not found' });
    }
  } catch (error) {
    next(error);
  }
});

export default router;
