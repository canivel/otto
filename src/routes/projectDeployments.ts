/**
 * Project Deployments API Routes
 * Project-level deployment configuration, environments, secrets, and runs
 */

import { Router, Request, Response, NextFunction } from 'express';
import {
  createDeploymentConfig,
  getProjectDeploymentConfig,
  deleteDeploymentConfig,
  triggerDeployment,
  getDeploymentRun,
  getDeploymentHistory,
  cancelDeployment,
  rollbackDeployment,
  detectProjectTypeForRepo,
  getRecommendationsForProjectType,
  getEnvironment,
  populateSecretsFromProvider,
  setupVercelProjectIfNeeded,
} from '../services/deploymentService.js';
import { syncAllSecretsToDeployment } from '../services/projectSecretsService.js';
import {
  setSecret,
  setSecrets,
  getSecretsMetadata,
  getSecret,
  deleteSecret,
  verifyEnvironmentAccess,
} from '../services/deploymentSecretsService.js';
import type { EnvironmentType, ProjectType, DeploymentTrigger } from '../db/schema/index.js';

const router = Router({ mergeParams: true });

// ============================================================================
// DEPLOYMENT CONFIGURATION
// ============================================================================

/**
 * Get deployment configuration for a project
 */
router.get('/:projectId/deployment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const config = await getProjectDeploymentConfig(projectId);

    if (!config) {
      res.status(404).json({ error: 'Deployment configuration not found' });
      return;
    }

    res.json({ deployment: config });
  } catch (error) {
    next(error);
  }
});

/**
 * Create or update deployment configuration
 */
router.post('/:projectId/deployment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const {
      providerId,
      projectType,
      detectedFrameworks,
      autoDeployOnMerge,
      previewEnvironments,
      buildCommand,
      outputDirectory,
      installCommand,
      rootDirectory,
      environments,
    } = req.body;

    if (!projectType) {
      res.status(400).json({ error: 'projectType is required' });
      return;
    }

    // Validate project type
    const validProjectTypes: ProjectType[] = ['frontend', 'backend', 'fullstack', 'static', 'api'];
    if (!validProjectTypes.includes(projectType)) {
      res.status(400).json({ error: `Invalid projectType. Must be one of: ${validProjectTypes.join(', ')}` });
      return;
    }

    // Validate environments if provided
    if (environments) {
      const validEnvTypes: EnvironmentType[] = ['development', 'staging', 'production'];
      for (const env of environments) {
        if (!validEnvTypes.includes(env)) {
          res.status(400).json({ error: `Invalid environment type: ${env}` });
          return;
        }
      }
    }

    const id = await createDeploymentConfig({
      projectId,
      providerId,
      projectType,
      detectedFrameworks,
      autoDeployOnMerge,
      previewEnvironments,
      buildCommand,
      outputDirectory,
      installCommand,
      rootDirectory,
      environments,
    });

    // If provider is set, auto-populate secrets from provider credentials
    let secretsPopulated = { created: 0, updated: 0 };
    let vercelSetup = null;
    if (providerId) {
      try {
        secretsPopulated = await populateSecretsFromProvider(projectId, providerId);
      } catch (populateError) {
        console.error('Failed to auto-populate secrets:', populateError);
        // Don't fail the whole request if secret population fails
      }

      // If Vercel provider, automatically create project and link GitHub repo
      try {
        vercelSetup = await setupVercelProjectIfNeeded(projectId, providerId);
        if (vercelSetup.created) {
          console.log('Vercel project created and linked:', vercelSetup.projectId);
        } else if (vercelSetup.error) {
          console.warn('Could not auto-create Vercel project:', vercelSetup.error);
        }
      } catch (vercelError) {
        console.error('Failed to setup Vercel project:', vercelError);
        // Don't fail the whole request if Vercel setup fails
      }
    }

    // Sync project secrets to new deployment environments
    let projectSecretsSynced = 0;
    try {
      projectSecretsSynced = await syncAllSecretsToDeployment(projectId);
    } catch (syncError) {
      console.warn('Failed to sync project secrets to deployment:', syncError);
    }

    // Return the full deployment config
    const deployment = await getProjectDeploymentConfig(projectId);
    res.status(201).json({ id, deployment, secretsPopulated, projectSecretsSynced, vercelSetup });
  } catch (error) {
    next(error);
  }
});

/**
 * Update deployment configuration
 * Auto-populates secrets when provider changes
 */
router.patch('/:projectId/deployment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const updates = req.body;

    // Get existing config
    const existingConfig = await getProjectDeploymentConfig(projectId);
    if (!existingConfig) {
      res.status(404).json({ error: 'Deployment configuration not found' });
      return;
    }

    // Merge updates with existing config
    const mergedConfig = {
      projectId,
      providerId: updates.providerId ?? existingConfig.providerId,
      projectType: updates.projectType ?? existingConfig.projectType,
      detectedFrameworks: updates.detectedFrameworks ?? existingConfig.detectedFrameworks,
      autoDeployOnMerge: updates.autoDeployOnMerge ?? existingConfig.autoDeployOnMerge,
      previewEnvironments: updates.previewEnvironments ?? existingConfig.previewEnvironments,
      buildCommand: updates.buildCommand ?? existingConfig.buildCommand,
      outputDirectory: updates.outputDirectory ?? existingConfig.outputDirectory,
      installCommand: updates.installCommand ?? existingConfig.installCommand,
      rootDirectory: updates.rootDirectory ?? existingConfig.rootDirectory,
    };

    // Update the config
    await createDeploymentConfig(mergedConfig);

    // If provider changed, auto-populate secrets from provider credentials
    let secretsPopulated = { created: 0, updated: 0 };
    let vercelSetup = null;
    const newProviderId = updates.providerId;
    const effectiveProviderId = newProviderId || existingConfig.providerId;

    if (newProviderId && newProviderId !== existingConfig.providerId) {
      try {
        secretsPopulated = await populateSecretsFromProvider(projectId, newProviderId);
      } catch (populateError) {
        console.error('Failed to auto-populate secrets:', populateError);
        // Don't fail the whole request if secret population fails
      }
    }

    // If Vercel provider exists (changed or not), try to set up project if not already done
    if (effectiveProviderId) {
      try {
        vercelSetup = await setupVercelProjectIfNeeded(projectId, effectiveProviderId);
        if (vercelSetup.created) {
          console.log('Vercel project created and linked:', vercelSetup.projectId);
        } else if (vercelSetup.error) {
          console.warn('Could not auto-create Vercel project:', vercelSetup.error);
        }
      } catch (vercelError) {
        console.error('Failed to setup Vercel project:', vercelError);
        // Don't fail the whole request if Vercel setup fails
      }
    }

    // Get updated config
    const updatedConfig = await getProjectDeploymentConfig(projectId);

    res.json({
      deployment: updatedConfig,
      secretsPopulated,
      vercelSetup,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Delete deployment configuration
 */
router.delete('/:projectId/deployment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const deleted = await deleteDeploymentConfig(projectId);

    if (deleted) {
      res.status(204).send();
    } else {
      res.status(404).json({ error: 'Configuration not found' });
    }
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// PROJECT TYPE DETECTION
// ============================================================================

/**
 * Detect project type from repository
 */
router.get('/:projectId/deployment/detect', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { repoOwner, repoName, branch } = req.query;

    if (!repoOwner || !repoName) {
      res.status(400).json({ error: 'repoOwner and repoName are required' });
      return;
    }

    const detected = await detectProjectTypeForRepo(
      repoOwner as string,
      repoName as string,
      (branch as string) || 'main'
    );

    res.json(detected);
  } catch (error) {
    next(error);
  }
});

/**
 * Get deployment provider recommendations
 */
router.post('/:projectId/deployment/recommendations', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectType, frameworks, languages, packageManager } = req.body;

    if (!projectType) {
      res.status(400).json({ error: 'projectType is required' });
      return;
    }

    const recommendations = getRecommendationsForProjectType({
      type: projectType,
      frameworks: frameworks || [],
      languages: languages || [],
      packageManager: packageManager || 'npm',
      confidence: 100,
    });

    res.json(recommendations);
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// ENVIRONMENTS
// ============================================================================

/**
 * Get environments for a project
 */
router.get('/:projectId/deployment/environments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const config = await getProjectDeploymentConfig(projectId);

    if (!config) {
      res.status(404).json({ error: 'Deployment configuration not found' });
      return;
    }

    res.json({ environments: config.environments || [] });
  } catch (error) {
    next(error);
  }
});

/**
 * Get a specific environment
 */
router.get('/:projectId/deployment/environments/:envId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    const environment = await getEnvironment(envId);
    res.json(environment);
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// SECRETS (ENVIRONMENT VARIABLES)
// ============================================================================

/**
 * Get secrets for an environment (values not exposed, only metadata)
 */
router.get('/:projectId/deployment/environments/:envId/secrets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    const secrets = await getSecretsMetadata(envId);
    res.json({ secrets });
  } catch (error) {
    next(error);
  }
});

/**
 * Reveal a secret value
 */
router.get('/:projectId/deployment/environments/:envId/secrets/:key/reveal', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;
    const key = req.params['key']!;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    const value = await getSecret(envId, key);
    if (value === null) {
      res.status(404).json({ error: 'Secret not found' });
      return;
    }

    res.json({ value });
  } catch (error) {
    next(error);
  }
});

/**
 * Set secrets for an environment
 */
router.post('/:projectId/deployment/environments/:envId/secrets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;
    const { key, value, secrets } = req.body;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    if (secrets && typeof secrets === 'object') {
      await setSecrets(envId, secrets);
      res.status(201).json({ message: 'Secrets set successfully' });
    } else if (key && value) {
      await setSecret(envId, key, value);
      res.status(201).json({ message: 'Secret set successfully' });
    } else {
      res.status(400).json({ error: 'Either key/value or secrets object required' });
    }
  } catch (error) {
    next(error);
  }
});

/**
 * Sync secrets from provider credentials
 * Populates all environments with env vars from the configured provider
 */
router.post('/:projectId/deployment/sync-secrets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;

    // Get deployment config
    const config = await getProjectDeploymentConfig(projectId);
    if (!config) {
      res.status(404).json({ error: 'Deployment configuration not found' });
      return;
    }

    if (!config.providerId) {
      res.status(400).json({ error: 'No provider configured for this deployment' });
      return;
    }

    // Populate secrets from provider
    const result = await populateSecretsFromProvider(projectId, config.providerId);

    res.json({
      message: 'Secrets synced from provider credentials',
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Delete a secret
 */
router.delete('/:projectId/deployment/environments/:envId/secrets/:key', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;
    const key = req.params['key']!;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    const deleted = await deleteSecret(envId, key);
    if (deleted) {
      res.status(204).send();
    } else {
      res.status(404).json({ error: 'Secret not found' });
    }
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// DEPLOYMENT RUNS
// ============================================================================

/**
 * Trigger a deployment
 */
router.post('/:projectId/deployment/environments/:envId/deploy', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const envId = req.params['envId']!;
    const { trigger, branch, commitSha, commitMessage, commitAuthor, runId } = req.body;

    const hasAccess = await verifyEnvironmentAccess(projectId, envId);
    if (!hasAccess) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }

    const validTriggers: DeploymentTrigger[] = ['auto_merge', 'manual', 'preview', 'rollback'];
    const deployTrigger: DeploymentTrigger = trigger || 'manual';
    if (!validTriggers.includes(deployTrigger)) {
      res.status(400).json({ error: `Invalid trigger. Must be one of: ${validTriggers.join(', ')}` });
      return;
    }

    const result = await triggerDeployment({
      environmentId: envId,
      trigger: deployTrigger,
      branch,
      commitSha,
      commitMessage,
      commitAuthor,
      runId,
    });

    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
});

/**
 * Get deployment history for a project
 */
router.get('/:projectId/deployment/runs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params['projectId']!;
    const limit = parseInt(req.query['limit'] as string) || 20;

    const runs = await getDeploymentHistory(projectId, limit);
    res.json(runs);
  } catch (error) {
    next(error);
  }
});

/**
 * Get a specific deployment run
 */
router.get('/:projectId/deployment/runs/:runId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const runId = req.params['runId']!;

    const run = await getDeploymentRun(runId);
    if (!run) {
      res.status(404).json({ error: 'Deployment run not found' });
      return;
    }

    res.json(run);
  } catch (error) {
    next(error);
  }
});

/**
 * Cancel a deployment
 */
router.post('/:projectId/deployment/runs/:runId/cancel', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const runId = req.params['runId']!;

    const cancelled = await cancelDeployment(runId);
    if (cancelled) {
      res.json({ message: 'Deployment cancelled' });
    } else {
      res.status(400).json({ error: 'Unable to cancel deployment' });
    }
  } catch (error) {
    next(error);
  }
});

/**
 * Rollback to a previous deployment
 */
router.post('/:projectId/deployment/runs/:runId/rollback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const runId = req.params['runId']!;

    const originalRun = await getDeploymentRun(runId);
    if (!originalRun) {
      res.status(404).json({ error: 'Deployment run not found' });
      return;
    }

    const result = await rollbackDeployment(originalRun.environmentId, runId);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
});

/**
 * Get deployment logs
 */
router.get('/:projectId/deployment/runs/:runId/logs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const runId = req.params['runId']!;
    const type = (req.query['type'] as 'build' | 'deploy' | 'all') || 'all';

    const run = await getDeploymentRun(runId);
    if (!run) {
      res.status(404).json({ error: 'Deployment run not found' });
      return;
    }

    let logs = '';
    if (type === 'build' || type === 'all') {
      logs += run.buildLogs || '';
    }
    if (type === 'deploy' || type === 'all') {
      logs += '\n' + (run.deployLogs || '');
    }

    res.json({ logs: logs.trim() });
  } catch (error) {
    next(error);
  }
});

export default router;
