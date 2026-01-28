/**
 * Base Deployment Provider Interface
 * All deployment providers must implement this interface
 */

import type { DeploymentProviderType, ProjectType } from '../../db/schema/index.js';

/**
 * Credentials for different provider types
 */
export interface VercelCredentials {
  token: string;
  teamId?: string;
}

export interface RailwayCredentials {
  token: string;
}

export interface SupabaseCredentials {
  accessToken: string;
  refreshToken?: string;
  organizationId?: string;
}

export interface ClerkCredentials {
  secretKey: string;
  publishableKey: string;
}

export interface AWSCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  roleArn?: string;
}

export interface GCPCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  region?: string;
}

export interface AzureCredentials {
  subscriptionId: string;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  resourceGroup?: string;
}

/**
 * Union of all credential types
 */
export type ProviderCredentials =
  | VercelCredentials
  | RailwayCredentials
  | SupabaseCredentials
  | ClerkCredentials
  | AWSCredentials
  | GCPCredentials
  | AzureCredentials;

/**
 * Options for deploying
 */
export interface DeployOptions {
  /** Source repository owner */
  repoOwner: string;
  /** Source repository name */
  repoName: string;
  /** Branch to deploy */
  branch: string;
  /** Commit SHA */
  commitSha?: string;
  /** Project type (frontend, backend, etc.) */
  projectType: ProjectType;
  /** Build command */
  buildCommand?: string;
  /** Output directory */
  outputDirectory?: string;
  /** Install command */
  installCommand?: string;
  /** Root directory (for monorepos) */
  rootDirectory?: string;
  /** Environment variables */
  envVars?: Record<string, string>;
  /** Is this a preview deployment */
  isPreview?: boolean;
  /** Name for the deployment/project */
  name?: string;
  /** Provider-specific configuration */
  providerConfig?: Record<string, unknown>;
}

/**
 * Result of a deployment
 */
export interface DeployResult {
  /** Was the deployment successful */
  success: boolean;
  /** Unique deployment ID from the provider */
  deploymentId: string;
  /** URL of the deployment */
  url?: string;
  /** Preview URL (if different from main URL) */
  previewUrl?: string;
  /** Build logs */
  buildLogs?: string;
  /** Deployment logs */
  deployLogs?: string;
  /** Error message if failed */
  error?: string;
  /** Error code for categorization */
  errorCode?: string;
  /** Duration in milliseconds */
  durationMs?: number;
  /** Additional metadata from provider */
  metadata?: Record<string, unknown>;
}

/**
 * Deployment status
 */
export interface DeploymentStatus {
  /** Current status */
  status: 'pending' | 'building' | 'deploying' | 'succeeded' | 'failed' | 'cancelled';
  /** Deployment URL if available */
  url?: string;
  /** Progress percentage (0-100) */
  progress?: number;
  /** Current step description */
  currentStep?: string;
  /** Error if failed */
  error?: string;
  /** Build logs (may be partial during build) */
  buildLogs?: string;
  /** Duration so far in milliseconds */
  durationMs?: number;
}

/**
 * Log stream callback
 */
export type LogStreamCallback = (log: string, type: 'build' | 'deploy' | 'error') => void;

/**
 * Base interface that all deployment providers must implement
 */
export interface DeploymentProvider {
  /** Provider name for display */
  readonly name: string;

  /** Provider type enum value */
  readonly type: DeploymentProviderType;

  /** Project types this provider supports */
  readonly supportedProjectTypes: ProjectType[];

  /**
   * Deploy an application
   * @param options Deployment options
   * @returns Deployment result
   */
  deploy(options: DeployOptions): Promise<DeployResult>;

  /**
   * Get the status of a deployment
   * @param deploymentId Deployment ID from the provider
   * @returns Current deployment status
   */
  getStatus(deploymentId: string): Promise<DeploymentStatus>;

  /**
   * Get the URL for a deployment
   * @param deploymentId Deployment ID
   * @returns URL or null if not available
   */
  getDeploymentUrl(deploymentId: string): Promise<string | null>;

  /**
   * Get the preview URL for a deployment
   * @param deploymentId Deployment ID
   * @returns Preview URL or null
   */
  getPreviewUrl(deploymentId: string): Promise<string | null>;

  /**
   * Get logs for a deployment
   * @param deploymentId Deployment ID
   * @param type Log type to retrieve
   * @returns Logs as string
   */
  getLogs(deploymentId: string, type?: 'build' | 'deploy' | 'all'): Promise<string>;

  /**
   * Stream logs for a deployment (real-time)
   * @param deploymentId Deployment ID
   * @param callback Callback for each log line
   * @returns Function to stop streaming
   */
  streamLogs?(deploymentId: string, callback: LogStreamCallback): Promise<() => void>;

  /**
   * Rollback to a previous deployment
   * @param environmentId Environment to rollback
   * @param targetDeploymentId Deployment to rollback to
   * @returns New deployment result
   */
  rollback(environmentId: string, targetDeploymentId: string): Promise<DeployResult>;

  /**
   * Cancel a running deployment
   * @param deploymentId Deployment to cancel
   * @returns Success status
   */
  cancel(deploymentId: string): Promise<boolean>;

  /**
   * Delete/cleanup a deployment
   * @param deploymentId Deployment to delete
   */
  cleanup(deploymentId: string): Promise<void>;

  /**
   * Test provider credentials
   * @returns true if credentials are valid
   */
  testCredentials(): Promise<boolean>;

  /**
   * Create or link a project in the provider
   * @param name Project name
   * @param repoOwner Repository owner
   * @param repoName Repository name
   * @returns External project ID
   */
  createProject?(name: string, repoOwner: string, repoName: string): Promise<string>;

  /**
   * Delete a project from the provider
   * @param projectId External project ID
   */
  deleteProject?(projectId: string): Promise<void>;

  /**
   * Set environment variables in the provider
   * @param projectId External project ID
   * @param environment Environment name
   * @param envVars Environment variables
   */
  setEnvironmentVariables?(
    projectId: string,
    environment: string,
    envVars: Record<string, string>
  ): Promise<void>;
}

/**
 * Base class with common functionality for providers
 */
export abstract class BaseDeploymentProvider implements DeploymentProvider {
  abstract readonly name: string;
  abstract readonly type: DeploymentProviderType;
  abstract readonly supportedProjectTypes: ProjectType[];

  protected credentials: ProviderCredentials;

  constructor(credentials: ProviderCredentials) {
    this.credentials = credentials;
  }

  abstract deploy(options: DeployOptions): Promise<DeployResult>;
  abstract getStatus(deploymentId: string): Promise<DeploymentStatus>;
  abstract getDeploymentUrl(deploymentId: string): Promise<string | null>;
  abstract getPreviewUrl(deploymentId: string): Promise<string | null>;
  abstract getLogs(deploymentId: string, type?: 'build' | 'deploy' | 'all'): Promise<string>;
  abstract rollback(environmentId: string, targetDeploymentId: string): Promise<DeployResult>;
  abstract cancel(deploymentId: string): Promise<boolean>;
  abstract cleanup(deploymentId: string): Promise<void>;
  abstract testCredentials(): Promise<boolean>;

  /**
   * Helper to create an error result
   */
  protected errorResult(error: string, errorCode?: string): DeployResult {
    const result: DeployResult = {
      success: false,
      deploymentId: '',
      error,
    };
    if (errorCode !== undefined) {
      result.errorCode = errorCode;
    }
    return result;
  }

  /**
   * Helper to create a success result
   */
  protected successResult(
    deploymentId: string,
    url?: string,
    metadata?: Record<string, unknown>
  ): DeployResult {
    const result: DeployResult = {
      success: true,
      deploymentId,
    };
    if (url !== undefined) {
      result.url = url;
    }
    if (metadata !== undefined) {
      result.metadata = metadata;
    }
    return result;
  }

  /**
   * Helper to wait for deployment with timeout
   */
  protected async waitForDeployment(
    deploymentId: string,
    timeoutMs: number = 600000, // 10 minutes
    pollIntervalMs: number = 5000
  ): Promise<DeploymentStatus> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeoutMs) {
      const status = await this.getStatus(deploymentId);

      if (status.status === 'succeeded' || status.status === 'failed' || status.status === 'cancelled') {
        return status;
      }

      await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
    }

    return {
      status: 'failed',
      error: 'Deployment timed out',
      durationMs: timeoutMs,
    };
  }
}

/**
 * Factory function type for creating providers
 */
export type ProviderFactory = (credentials: ProviderCredentials) => DeploymentProvider;

/**
 * Registry of provider factories
 */
export const providerRegistry: Map<DeploymentProviderType, ProviderFactory> = new Map();

/**
 * Register a provider factory
 */
export function registerProvider(type: DeploymentProviderType, factory: ProviderFactory): void {
  providerRegistry.set(type, factory);
}

/**
 * Create a provider instance
 */
export function createProvider(
  type: DeploymentProviderType,
  credentials: ProviderCredentials
): DeploymentProvider | null {
  const factory = providerRegistry.get(type);
  if (!factory) {
    console.error(`[DeploymentProviders] No factory registered for provider type: ${type}`);
    return null;
  }
  return factory(credentials);
}
