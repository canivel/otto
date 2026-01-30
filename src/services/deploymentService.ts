/**
 * Deployment Service
 * Core deployment logic that orchestrates providers, environments, and runs
 */

import { getDb } from '../db/index.js';
import {
  deploymentProviders,
  projectDeployments,
  deploymentEnvironments,
  deploymentRuns,
  projects,
  type DeploymentProviderType,
  type ProjectType,
  type EnvironmentType,
  type DeploymentStatus as DbDeploymentStatus,
  type DeploymentTrigger,
} from '../db/schema/index.js';
import { eq, desc } from 'drizzle-orm';
import { decryptCredentials, encryptCredentials } from './claudeAuthService.js';
import {
  createProvider,
  type ProviderCredentials,
  type DeployOptions,
  type DeployResult,
} from './deploymentProviders/index.js';
import { getSecretsForDeployment } from './deploymentSecretsService.js';
import {
  detectProjectType,
  getProviderRecommendations,
  type DetectedProjectType,
  type DeploymentRecommendation,
} from './projectTypeDetectionService.js';

/**
 * Configuration for creating a deployment setup
 */
export interface DeploymentConfig {
  projectId: string;
  providerId?: string;
  projectType: ProjectType;
  detectedFrameworks?: string[];
  autoDeployOnMerge?: boolean;
  previewEnvironments?: boolean;
  buildCommand?: string;
  outputDirectory?: string;
  installCommand?: string;
  rootDirectory?: string;
  environments?: EnvironmentType[];
}

/**
 * Input for triggering a deployment
 */
export interface TriggerDeploymentInput {
  environmentId: string;
  trigger: DeploymentTrigger;
  branch?: string;
  commitSha?: string;
  commitMessage?: string;
  commitAuthor?: string;
  runId?: string;
}

/**
 * Provider credentials input
 */
export interface ProviderCredentialsInput {
  orgId: string;
  provider: DeploymentProviderType;
  name: string;
  credentials: ProviderCredentials;
  config?: Record<string, unknown>;
  isDefault?: boolean;
}

// ============================================================================
// PROVIDER MANAGEMENT
// ============================================================================

/**
 * Custom error for duplicate provider name
 */
export class DuplicateProviderError extends Error {
  constructor(name: string) {
    super(`A provider with name "${name}" already exists in this organization`);
    this.name = 'DuplicateProviderError';
  }
}

/**
 * Add a deployment provider for an organization
 */
export async function addDeploymentProvider(
  input: ProviderCredentialsInput
): Promise<string> {
  const db = getDb();
  const { encrypted, iv, tag } = encryptCredentials(input.credentials as unknown as Record<string, unknown>);

  try {
    const [provider] = await db
      .insert(deploymentProviders)
      .values({
        orgId: input.orgId,
        provider: input.provider,
        name: input.name,
        encryptedCredentials: encrypted,
        encryptionIv: iv,
        encryptionTag: tag,
        config: input.config || {},
        isDefault: input.isDefault || false,
      })
      .returning({ id: deploymentProviders.id });

    if (!provider) {
      throw new Error('Failed to create deployment provider');
    }

    return provider.id;
  } catch (error) {
    // Check for unique constraint violation (PostgreSQL error code 23505)
    if (
      error instanceof Error &&
      (error.message.includes('unique constraint') ||
        error.message.includes('duplicate key') ||
        (error as { code?: string }).code === '23505')
    ) {
      throw new DuplicateProviderError(input.name);
    }
    throw error;
  }
}

/**
 * Get a provider's decrypted credentials
 */
export async function getProviderCredentials(
  providerId: string
): Promise<{ provider: DeploymentProviderType; credentials: ProviderCredentials } | null> {
  const db = getDb();

  const [result] = await db
    .select()
    .from(deploymentProviders)
    .where(eq(deploymentProviders.id, providerId))
    .limit(1);

  if (!result) {
    return null;
  }

  const credentials = decryptCredentials(
    result.encryptedCredentials,
    result.encryptionIv,
    result.encryptionTag
  ) as ProviderCredentials;

  return {
    provider: result.provider,
    credentials,
  };
}

/**
 * Get all providers for an organization
 */
export async function getOrganizationProviders(orgId: string) {
  const db = getDb();

  return db
    .select({
      id: deploymentProviders.id,
      provider: deploymentProviders.provider,
      name: deploymentProviders.name,
      isDefault: deploymentProviders.isDefault,
      createdAt: deploymentProviders.createdAt,
    })
    .from(deploymentProviders)
    .where(eq(deploymentProviders.orgId, orgId))
    .orderBy(desc(deploymentProviders.isDefault), deploymentProviders.name);
}

/**
 * Test provider credentials (by provider ID)
 */
export async function testProviderCredentials(providerId: string): Promise<boolean> {
  const providerData = await getProviderCredentials(providerId);
  if (!providerData) {
    return false;
  }

  const provider = createProvider(providerData.provider, providerData.credentials);
  if (!provider) {
    return false;
  }

  return provider.testCredentials();
}

/**
 * Test credentials directly without storing them
 */
export async function testCredentialsDirect(
  providerType: DeploymentProviderType,
  credentials: ProviderCredentials
): Promise<{ valid: boolean; error?: string }> {
  try {
    console.log(`[deploymentService] Testing credentials for provider: ${providerType}`);
    console.log(`[deploymentService] Credentials keys:`, Object.keys(credentials));

    const provider = createProvider(providerType, credentials);
    if (!provider) {
      console.error(`[deploymentService] Provider ${providerType} is not supported`);
      return { valid: false, error: `Provider ${providerType} is not supported` };
    }

    const valid = await provider.testCredentials();
    console.log(`[deploymentService] Test result for ${providerType}:`, valid);
    return { valid, error: valid ? undefined : 'Credential validation failed' };
  } catch (error) {
    console.error(`[deploymentService] Exception testing ${providerType}:`, error);
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Failed to test credentials',
    };
  }
}

/**
 * Delete a deployment provider
 */
export async function deleteDeploymentProvider(providerId: string): Promise<boolean> {
  const db = getDb();

  const result = await db
    .delete(deploymentProviders)
    .where(eq(deploymentProviders.id, providerId))
    .returning({ id: deploymentProviders.id });

  return result.length > 0;
}

// ============================================================================
// PROJECT DEPLOYMENT CONFIGURATION
// ============================================================================

/**
 * Create or update deployment configuration for a project
 */
export async function createDeploymentConfig(
  config: DeploymentConfig
): Promise<string> {
  const db = getDb();

  // Check if config already exists
  const existing = await db
    .select({ id: projectDeployments.id })
    .from(projectDeployments)
    .where(eq(projectDeployments.projectId, config.projectId))
    .limit(1);

  const existingRecord = existing[0];
  if (existingRecord) {
    // Update existing
    await db
      .update(projectDeployments)
      .set({
        providerId: config.providerId,
        projectType: config.projectType,
        detectedFrameworks: config.detectedFrameworks || [],
        autoDeployOnMerge: config.autoDeployOnMerge ?? true,
        previewEnvironments: config.previewEnvironments ?? true,
        buildCommand: config.buildCommand,
        outputDirectory: config.outputDirectory,
        installCommand: config.installCommand,
        rootDirectory: config.rootDirectory,
        updatedAt: new Date(),
      })
      .where(eq(projectDeployments.projectId, config.projectId));

    // Check if environments exist, create defaults if not
    const existingEnvs = await db
      .select({ id: deploymentEnvironments.id })
      .from(deploymentEnvironments)
      .where(eq(deploymentEnvironments.deploymentId, existingRecord.id))
      .limit(1);

    if (existingEnvs.length === 0) {
      // No environments exist - create defaults
      const environmentsToCreate = config.environments || ['development', 'staging', 'production'];
      await createEnvironments(existingRecord.id, environmentsToCreate);
    } else if (config.environments) {
      // Environments specified - create/update them
      await createEnvironments(existingRecord.id, config.environments);
    }

    return existingRecord.id;
  }

  // Create new
  const [deployment] = await db
    .insert(projectDeployments)
    .values({
      projectId: config.projectId,
      providerId: config.providerId,
      projectType: config.projectType,
      detectedFrameworks: config.detectedFrameworks || [],
      autoDeployOnMerge: config.autoDeployOnMerge ?? true,
      previewEnvironments: config.previewEnvironments ?? true,
      buildCommand: config.buildCommand,
      outputDirectory: config.outputDirectory,
      installCommand: config.installCommand,
      rootDirectory: config.rootDirectory,
    })
    .returning({ id: projectDeployments.id });

  if (!deployment) {
    throw new Error('Failed to create deployment configuration');
  }

  // Create environments - use specified or create defaults
  const environmentsToCreate = config.environments || ['development', 'staging', 'production'];
  await createEnvironments(deployment.id, environmentsToCreate);

  return deployment.id;
}

/**
 * Get deployment configuration for a project
 */
export async function getProjectDeploymentConfig(projectId: string) {
  const db = getDb();

  const [config] = await db
    .select()
    .from(projectDeployments)
    .where(eq(projectDeployments.projectId, projectId))
    .limit(1);

  if (!config) {
    return null;
  }

  // Get environments
  const environments = await db
    .select()
    .from(deploymentEnvironments)
    .where(eq(deploymentEnvironments.deploymentId, config.id))
    .orderBy(deploymentEnvironments.displayOrder);

  // Get provider details if providerId exists
  let provider = null;
  if (config.providerId) {
    const [providerData] = await db
      .select()
      .from(deploymentProviders)
      .where(eq(deploymentProviders.id, config.providerId))
      .limit(1);

    if (providerData) {
      // Don't include credentials in response
      provider = {
        id: providerData.id,
        provider: providerData.provider,
        name: providerData.name,
        isDefault: providerData.isDefault,
        createdAt: providerData.createdAt,
        updatedAt: providerData.updatedAt,
      };
    }
  }

  return {
    ...config,
    environments,
    provider,
  };
}

/**
 * Delete deployment configuration
 */
export async function deleteDeploymentConfig(projectId: string): Promise<boolean> {
  const db = getDb();

  const result = await db
    .delete(projectDeployments)
    .where(eq(projectDeployments.projectId, projectId))
    .returning({ id: projectDeployments.id });

  return result.length > 0;
}

// ============================================================================
// ENVIRONMENT MANAGEMENT
// ============================================================================

/**
 * Create environments for a deployment config
 */
async function createEnvironments(
  deploymentId: string,
  environments: EnvironmentType[]
): Promise<void> {
  const db = getDb();

  const envNames: Record<EnvironmentType, { name: string; order: number }> = {
    development: { name: 'Development', order: 0 },
    staging: { name: 'Staging', order: 1 },
    production: { name: 'Production', order: 2 },
  };

  for (const envType of environments) {
    const envConfig = envNames[envType];

    // Upsert environment
    await db
      .insert(deploymentEnvironments)
      .values({
        deploymentId,
        type: envType,
        name: envConfig.name,
        displayOrder: envConfig.order,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: [deploymentEnvironments.deploymentId, deploymentEnvironments.type],
        set: {
          name: envConfig.name,
          displayOrder: envConfig.order,
          isActive: true,
          updatedAt: new Date(),
        },
      });
  }
}

/**
 * Get environment by ID
 */
export async function getEnvironment(environmentId: string) {
  const db = getDb();

  const [env] = await db
    .select()
    .from(deploymentEnvironments)
    .where(eq(deploymentEnvironments.id, environmentId))
    .limit(1);

  return env || null;
}

/**
 * Update environment URL
 */
export async function updateEnvironmentUrl(
  environmentId: string,
  url: string
): Promise<void> {
  const db = getDb();

  await db
    .update(deploymentEnvironments)
    .set({
      url,
      updatedAt: new Date(),
    })
    .where(eq(deploymentEnvironments.id, environmentId));
}

// ============================================================================
// DEPLOYMENT OPERATIONS
// ============================================================================

/**
 * Trigger a deployment
 */
export async function triggerDeployment(
  input: TriggerDeploymentInput
): Promise<DeployResult & { deploymentRunId: string }> {
  const db = getDb();

  // Get environment and deployment config
  const [environment] = await db
    .select()
    .from(deploymentEnvironments)
    .where(eq(deploymentEnvironments.id, input.environmentId))
    .limit(1);

  if (!environment) {
    throw new Error('Environment not found');
  }

  const [deployConfig] = await db
    .select()
    .from(projectDeployments)
    .where(eq(projectDeployments.id, environment.deploymentId))
    .limit(1);

  if (!deployConfig) {
    throw new Error('Deployment config not found');
  }

  // Get provider
  if (!deployConfig.providerId) {
    throw new Error('No deployment provider configured');
  }

  const providerData = await getProviderCredentials(deployConfig.providerId);
  if (!providerData) {
    throw new Error('Provider credentials not found');
  }

  const provider = createProvider(providerData.provider, providerData.credentials);
  if (!provider) {
    throw new Error(`Provider ${providerData.provider} not available`);
  }

  // Get project info
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, deployConfig.projectId))
    .limit(1);

  if (!project) {
    throw new Error('Project not found');
  }

  // Create deployment run record
  const [run] = await db
    .insert(deploymentRuns)
    .values({
      environmentId: input.environmentId,
      runId: input.runId,
      trigger: input.trigger,
      status: 'pending',
      branch: input.branch,
      commitSha: input.commitSha,
      commitMessage: input.commitMessage,
      commitAuthor: input.commitAuthor,
      startedAt: new Date(),
    })
    .returning({ id: deploymentRuns.id });

  if (!run) {
    throw new Error('Failed to create deployment run');
  }

  // Update status to building
  await updateDeploymentRunStatus(run.id, 'building');

  try {
    // Get secrets for deployment
    const envVars = await getSecretsForDeployment(input.environmentId);
    const envVarsRecord = Object.fromEntries(envVars.map(({ key, value }) => [key, value]));

    // Parse repo info from project
    const repoUrl = project.githubRepoUrl || '';
    const repoMatch = repoUrl.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
    const repoOwner = repoMatch?.[1] || '';
    const repoName = repoMatch?.[2] || project.name;

    // Prepare deploy options
    const deployOptions: DeployOptions = {
      repoOwner,
      repoName,
      branch: input.branch || environment.branch || 'main',
      projectType: deployConfig.projectType,
      envVars: envVarsRecord,
      isPreview: input.trigger === 'preview',
      name: project.name,
      providerConfig: {
        projectId: environment.externalProjectId,
        ...(environment.config as Record<string, unknown> || {}),
      },
    };
    if (input.commitSha) {
      deployOptions.commitSha = input.commitSha;
    }
    if (deployConfig.buildCommand) {
      deployOptions.buildCommand = deployConfig.buildCommand;
    }
    if (deployConfig.outputDirectory) {
      deployOptions.outputDirectory = deployConfig.outputDirectory;
    }
    if (deployConfig.installCommand) {
      deployOptions.installCommand = deployConfig.installCommand;
    }
    if (deployConfig.rootDirectory) {
      deployOptions.rootDirectory = deployConfig.rootDirectory;
    }

    // Update status to deploying
    await updateDeploymentRunStatus(run.id, 'deploying');

    // Trigger deployment
    const result = await provider.deploy(deployOptions);

    // Update run with result
    await db
      .update(deploymentRuns)
      .set({
        status: result.success ? 'succeeded' : 'failed',
        deploymentUrl: result.url,
        previewUrl: result.previewUrl,
        externalDeploymentId: result.deploymentId,
        buildLogs: result.buildLogs,
        deployLogs: result.deployLogs,
        errorMessage: result.error,
        errorCode: result.errorCode,
        durationMs: result.durationMs,
        completedAt: new Date(),
        metadata: result.metadata || {},
      })
      .where(eq(deploymentRuns.id, run.id));

    // Update environment URL if successful
    if (result.success && result.url) {
      await updateEnvironmentUrl(input.environmentId, result.url);
    }

    return {
      ...result,
      deploymentRunId: run.id,
    };
  } catch (error) {
    // Update run with error
    await db
      .update(deploymentRuns)
      .set({
        status: 'failed',
        errorMessage: error instanceof Error ? error.message : 'Deployment failed',
        completedAt: new Date(),
      })
      .where(eq(deploymentRuns.id, run.id));

    return {
      success: false,
      deploymentId: '',
      error: error instanceof Error ? error.message : 'Deployment failed',
      deploymentRunId: run.id,
    };
  }
}

/**
 * Update deployment run status
 */
async function updateDeploymentRunStatus(
  runId: string,
  status: DbDeploymentStatus
): Promise<void> {
  const db = getDb();

  await db
    .update(deploymentRuns)
    .set({
      status,
    })
    .where(eq(deploymentRuns.id, runId));
}

/**
 * Get deployment run by ID
 */
export async function getDeploymentRun(runId: string) {
  const db = getDb();

  const [run] = await db
    .select()
    .from(deploymentRuns)
    .where(eq(deploymentRuns.id, runId))
    .limit(1);

  return run || null;
}

/**
 * Get deployment history for a project
 */
export async function getDeploymentHistory(projectId: string, limit: number = 20) {
  const db = getDb();

  return db
    .select({
      id: deploymentRuns.id,
      status: deploymentRuns.status,
      trigger: deploymentRuns.trigger,
      branch: deploymentRuns.branch,
      commitSha: deploymentRuns.commitSha,
      commitMessage: deploymentRuns.commitMessage,
      deploymentUrl: deploymentRuns.deploymentUrl,
      previewUrl: deploymentRuns.previewUrl,
      durationMs: deploymentRuns.durationMs,
      startedAt: deploymentRuns.startedAt,
      completedAt: deploymentRuns.completedAt,
      environmentType: deploymentEnvironments.type,
      environmentName: deploymentEnvironments.name,
    })
    .from(deploymentRuns)
    .innerJoin(
      deploymentEnvironments,
      eq(deploymentRuns.environmentId, deploymentEnvironments.id)
    )
    .innerJoin(
      projectDeployments,
      eq(deploymentEnvironments.deploymentId, projectDeployments.id)
    )
    .where(eq(projectDeployments.projectId, projectId))
    .orderBy(desc(deploymentRuns.createdAt))
    .limit(limit);
}

/**
 * Cancel a deployment
 */
export async function cancelDeployment(runId: string): Promise<boolean> {
  const run = await getDeploymentRun(runId);
  if (!run || run.status === 'succeeded' || run.status === 'failed') {
    return false;
  }

  const db = getDb();

  // Get environment and provider
  const [environment] = await db
    .select()
    .from(deploymentEnvironments)
    .where(eq(deploymentEnvironments.id, run.environmentId))
    .limit(1);

  if (!environment) {
    return false;
  }

  const [deployConfig] = await db
    .select()
    .from(projectDeployments)
    .where(eq(projectDeployments.id, environment.deploymentId))
    .limit(1);

  if (!deployConfig?.providerId) {
    return false;
  }

  const providerData = await getProviderCredentials(deployConfig.providerId);
  if (!providerData) {
    return false;
  }

  const provider = createProvider(providerData.provider, providerData.credentials);
  if (!provider || !run.externalDeploymentId) {
    return false;
  }

  const cancelled = await provider.cancel(run.externalDeploymentId);

  if (cancelled) {
    await updateDeploymentRunStatus(runId, 'cancelled');
  }

  return cancelled;
}

/**
 * Rollback to a previous deployment
 */
export async function rollbackDeployment(
  environmentId: string,
  targetRunId: string
): Promise<DeployResult & { deploymentRunId: string }> {
  const targetRun = await getDeploymentRun(targetRunId);
  if (!targetRun || targetRun.status !== 'succeeded') {
    throw new Error('Target deployment not found or was not successful');
  }

  const deployInput: TriggerDeploymentInput = {
    environmentId,
    trigger: 'rollback',
  };
  if (targetRun.branch) {
    deployInput.branch = targetRun.branch;
  }
  if (targetRun.commitSha) {
    deployInput.commitSha = targetRun.commitSha;
  }

  return triggerDeployment(deployInput);
}

// ============================================================================
// AUTOMATIC SECRET POPULATION
// ============================================================================

/**
 * Mapping from provider credentials to environment variables
 * When a provider is configured, these env vars are auto-created
 */
const PROVIDER_ENV_VAR_MAPPING: Record<DeploymentProviderType, Array<{
  credentialKey: string;
  envVarName: string;
  description: string;
}>> = {
  vercel: [
    { credentialKey: 'token', envVarName: 'VERCEL_TOKEN', description: 'Vercel API token' },
    { credentialKey: 'teamId', envVarName: 'VERCEL_TEAM_ID', description: 'Vercel team ID' },
  ],
  railway: [
    { credentialKey: 'apiToken', envVarName: 'RAILWAY_TOKEN', description: 'Railway API token' },
  ],
  supabase: [
    { credentialKey: 'accessToken', envVarName: 'SUPABASE_ACCESS_TOKEN', description: 'Supabase management API token' },
    // Note: SUPABASE_URL, SUPABASE_ANON_KEY etc are project-specific, not org-level credentials
  ],
  clerk: [
    { credentialKey: 'secretKey', envVarName: 'CLERK_SECRET_KEY', description: 'Clerk secret key' },
    { credentialKey: 'publishableKey', envVarName: 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', description: 'Clerk publishable key' },
  ],
  aws_ecs: [
    { credentialKey: 'accessKeyId', envVarName: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID' },
    { credentialKey: 'secretAccessKey', envVarName: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key' },
    { credentialKey: 'region', envVarName: 'AWS_REGION', description: 'AWS region' },
  ],
  aws_lambda: [
    { credentialKey: 'accessKeyId', envVarName: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID' },
    { credentialKey: 'secretAccessKey', envVarName: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key' },
    { credentialKey: 'region', envVarName: 'AWS_REGION', description: 'AWS region' },
  ],
  aws_s3_cloudfront: [
    { credentialKey: 'accessKeyId', envVarName: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID' },
    { credentialKey: 'secretAccessKey', envVarName: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key' },
    { credentialKey: 'region', envVarName: 'AWS_REGION', description: 'AWS region' },
    { credentialKey: 'bucketName', envVarName: 'AWS_S3_BUCKET', description: 'S3 bucket name' },
  ],
  gcp_cloud_run: [
    { credentialKey: 'serviceAccountKey', envVarName: 'GOOGLE_APPLICATION_CREDENTIALS_JSON', description: 'GCP service account JSON' },
    { credentialKey: 'projectId', envVarName: 'GCP_PROJECT_ID', description: 'GCP project ID' },
    { credentialKey: 'region', envVarName: 'GCP_REGION', description: 'GCP region' },
  ],
  gcp_firebase: [
    { credentialKey: 'serviceAccountKey', envVarName: 'FIREBASE_SERVICE_ACCOUNT_JSON', description: 'Firebase service account JSON' },
    { credentialKey: 'projectId', envVarName: 'FIREBASE_PROJECT_ID', description: 'Firebase project ID' },
  ],
  azure_app_service: [
    { credentialKey: 'subscriptionId', envVarName: 'AZURE_SUBSCRIPTION_ID', description: 'Azure subscription ID' },
    { credentialKey: 'tenantId', envVarName: 'AZURE_TENANT_ID', description: 'Azure tenant ID' },
    { credentialKey: 'clientId', envVarName: 'AZURE_CLIENT_ID', description: 'Azure client ID' },
    { credentialKey: 'clientSecret', envVarName: 'AZURE_CLIENT_SECRET', description: 'Azure client secret' },
  ],
  azure_static_web_apps: [
    { credentialKey: 'subscriptionId', envVarName: 'AZURE_SUBSCRIPTION_ID', description: 'Azure subscription ID' },
    { credentialKey: 'tenantId', envVarName: 'AZURE_TENANT_ID', description: 'Azure tenant ID' },
    { credentialKey: 'clientId', envVarName: 'AZURE_CLIENT_ID', description: 'Azure client ID' },
    { credentialKey: 'clientSecret', envVarName: 'AZURE_CLIENT_SECRET', description: 'Azure client secret' },
    { credentialKey: 'deploymentToken', envVarName: 'AZURE_STATIC_WEB_APPS_API_TOKEN', description: 'Azure SWA deployment token' },
  ],
};

/**
 * Auto-populate environment secrets from provider credentials
 * When a provider is selected for a project, this populates the secrets
 * for all environments with the provider's credentials mapped to env vars
 */
export async function populateSecretsFromProvider(
  projectId: string,
  providerId: string
): Promise<{ created: number; updated: number }> {
  const { setSecrets } = await import('./deploymentSecretsService.js');

  console.log('[populateSecretsFromProvider] Starting for project:', projectId, 'provider:', providerId);

  // Get provider credentials
  const providerData = await getProviderCredentials(providerId);
  if (!providerData) {
    console.log('[populateSecretsFromProvider] Provider not found');
    throw new Error('Provider not found');
  }

  console.log('[populateSecretsFromProvider] Provider type:', providerData.provider);

  // Get the mapping for this provider type
  const mapping = PROVIDER_ENV_VAR_MAPPING[providerData.provider];
  if (!mapping || mapping.length === 0) {
    console.log('[populateSecretsFromProvider] No mapping for provider type');
    return { created: 0, updated: 0 };
  }

  console.log('[populateSecretsFromProvider] Mapping:', mapping.map(m => m.envVarName));

  // Build the secrets object from credentials
  const secrets: Record<string, string> = {};
  const credentials = providerData.credentials as unknown as Record<string, string>;

  console.log('[populateSecretsFromProvider] Credential keys available:', Object.keys(credentials));

  for (const { credentialKey, envVarName } of mapping) {
    const value = credentials[credentialKey];
    if (value) {
      secrets[envVarName] = '***' + value.slice(-4); // Log partial for debugging
      console.log('[populateSecretsFromProvider] Found credential', credentialKey, '->', envVarName);
    } else {
      console.log('[populateSecretsFromProvider] Missing credential:', credentialKey);
    }
  }

  // Rebuild secrets with actual values for storage
  const actualSecrets: Record<string, string> = {};
  for (const { credentialKey, envVarName } of mapping) {
    const value = credentials[credentialKey];
    if (value) {
      actualSecrets[envVarName] = value;
    }
  }

  if (Object.keys(actualSecrets).length === 0) {
    console.log('[populateSecretsFromProvider] No secrets to create');
    return { created: 0, updated: 0 };
  }

  // Get all environments for this project
  const config = await getProjectDeploymentConfig(projectId);
  console.log('[populateSecretsFromProvider] Config:', config ? 'found' : 'not found', 'environments:', config?.environments?.length || 0);

  if (!config || !config.environments || config.environments.length === 0) {
    console.log('[populateSecretsFromProvider] No environments to populate');
    return { created: 0, updated: 0 };
  }

  // Populate secrets for each environment
  let totalCreated = 0;
  for (const env of config.environments) {
    console.log('[populateSecretsFromProvider] Setting secrets for environment:', env.id, env.type);
    await setSecrets(env.id, actualSecrets);
    totalCreated += Object.keys(actualSecrets).length;
  }

  console.log('[populateSecretsFromProvider] Total secrets created:', totalCreated);

  return {
    created: totalCreated,
    updated: 0
  };
}

/**
 * Automatically set up Vercel project and link GitHub repository
 * Called when a Vercel provider is configured for a project
 */
export async function setupVercelProjectIfNeeded(
  projectId: string,
  providerId: string
): Promise<{ created: boolean; projectId?: string; error?: string }> {
  try {
    console.log('[setupVercelProject] Starting for project:', projectId, 'provider:', providerId);

    // Get provider info
    const providerData = await getProviderCredentials(providerId);
    if (!providerData || providerData.provider !== 'vercel') {
      console.log('[setupVercelProject] Not a Vercel provider, skipping');
      return { created: false };
    }

    // Get project info including GitHub repo URL
    const db = getDb();
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project || !project.githubRepoUrl) {
      console.log('[setupVercelProject] No GitHub repo URL found for project');
      return { created: false, error: 'No GitHub repository URL configured for this project' };
    }

    console.log('[setupVercelProject] Project GitHub URL:', project.githubRepoUrl);

    // Extract repo owner and name from GitHub URL
    const repoMatch = project.githubRepoUrl.match(/github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?$/);
    if (!repoMatch) {
      console.log('[setupVercelProject] Could not parse GitHub URL');
      return { created: false, error: 'Invalid GitHub repository URL format' };
    }

    const repoOwner = repoMatch[1];
    const repoName = repoMatch[2];
    console.log('[setupVercelProject] Repo owner:', repoOwner, 'name:', repoName);

    // Create Vercel provider instance
    const provider = createProvider('vercel', providerData.credentials);
    if (!provider) {
      console.log('[setupVercelProject] Failed to create Vercel provider');
      return { created: false, error: 'Failed to create Vercel provider' };
    }

    // Check if provider has createProject method
    if (!('createProject' in provider) || typeof provider.createProject !== 'function') {
      console.log('[setupVercelProject] Provider does not support createProject');
      return { created: false, error: 'Provider does not support project creation' };
    }

    // Create Vercel project with GitHub integration
    const projectName = project.slug || project.name.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    console.log('[setupVercelProject] Creating Vercel project:', projectName);

    const vercelProjectId = await provider.createProject(projectName, repoOwner, repoName);
    console.log('[setupVercelProject] Vercel project created:', vercelProjectId);

    // Update deployment config with Vercel project ID
    const deploymentConfig = await getProjectDeploymentConfig(projectId);
    if (deploymentConfig) {
      await db
        .update(projectDeployments)
        .set({
          config: {
            ...deploymentConfig.config,
            vercelProjectId,
            projectName,
            repoUrl: project.githubRepoUrl,
            repoOwner,
            repoName,
          },
          updatedAt: new Date(),
        })
        .where(eq(projectDeployments.id, deploymentConfig.id));

      console.log('[setupVercelProject] Deployment config updated with Vercel project ID');
    }

    return {
      created: true,
      projectId: vercelProjectId,
    };
  } catch (error) {
    console.error('[setupVercelProject] Error:', error);
    return {
      created: false,
      error: error instanceof Error ? error.message : 'Failed to create Vercel project',
    };
  }
}

/**
 * Get the environment variable mapping for a provider type
 * Used by frontend to show what env vars will be created
 */
export function getProviderEnvVarMapping(
  providerType: DeploymentProviderType
): Array<{ credentialKey: string; envVarName: string; description: string }> {
  return PROVIDER_ENV_VAR_MAPPING[providerType] || [];
}

// ============================================================================
// PROJECT TYPE DETECTION
// ============================================================================

/**
 * Detect project type from GitHub repository
 */
export async function detectProjectTypeForRepo(
  repoOwner: string,
  repoName: string,
  branch: string = 'main',
  githubToken?: string
): Promise<DetectedProjectType> {
  return detectProjectType(repoOwner, repoName, branch, githubToken);
}

/**
 * Get provider recommendations for a detected project type
 */
export function getRecommendationsForProjectType(
  detected: DetectedProjectType
): DeploymentRecommendation[] {
  return getProviderRecommendations(detected);
}
