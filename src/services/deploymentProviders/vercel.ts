/**
 * Vercel Deployment Provider
 * Handles deployments to Vercel platform
 */

import {
  BaseDeploymentProvider,
  DeployOptions,
  DeployResult,
  DeploymentStatus,
  VercelCredentials,
  registerProvider,
} from './base.js';
import type { DeploymentProviderType, ProjectType } from '../../db/schema/index.js';

const VERCEL_API_BASE = 'https://api.vercel.com';

/**
 * Vercel API response types
 */
interface VercelDeployment {
  id: string;
  uid: string;
  name: string;
  url: string;
  state: 'BUILDING' | 'ERROR' | 'INITIALIZING' | 'QUEUED' | 'READY' | 'CANCELED';
  readyState: 'BUILDING' | 'ERROR' | 'INITIALIZING' | 'QUEUED' | 'READY' | 'CANCELED';
  createdAt: number;
  buildingAt?: number;
  ready?: number;
  target?: 'production' | 'preview';
  meta?: {
    githubCommitSha?: string;
    githubCommitRef?: string;
    githubCommitMessage?: string;
    githubCommitAuthorName?: string;
  };
  inspectorUrl?: string;
  alias?: string[];
}

interface VercelProject {
  id: string;
  name: string;
  framework?: string;
  link?: {
    type: string;
    repo: string;
    repoId: number;
  };
}

/**
 * Vercel deployment provider implementation
 */
export class VercelProvider extends BaseDeploymentProvider {
  readonly name = 'Vercel';
  readonly type: DeploymentProviderType = 'vercel';
  readonly supportedProjectTypes: ProjectType[] = ['frontend', 'fullstack', 'static'];

  private get token(): string {
    return (this.credentials as VercelCredentials).token;
  }

  private get teamId(): string | undefined {
    return (this.credentials as VercelCredentials).teamId;
  }

  /**
   * Make an authenticated request to the Vercel API
   */
  private async apiRequest<T>(
    path: string,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
    body?: unknown
  ): Promise<T> {
    const url = new URL(path, VERCEL_API_BASE);

    // Add team ID if available
    if (this.teamId) {
      url.searchParams.set('teamId', this.teamId);
    }

    const fetchOptions: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
    };
    if (body) {
      fetchOptions.body = JSON.stringify(body);
    }

    const response = await fetch(url.toString(), fetchOptions);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: { message: response.statusText } })) as { error?: { message?: string } };
      throw new Error(errorData.error?.message || `Vercel API error: ${response.status}`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Deploy to Vercel
   */
  async deploy(options: DeployOptions): Promise<DeployResult> {
    const startTime = Date.now();

    try {
      // First, ensure we have a project linked
      let projectId = options.providerConfig?.projectId as string | undefined;

      if (!projectId) {
        // Create or find the project
        projectId = await this.findOrCreateProject(
          options.name || options.repoName,
          options.repoOwner,
          options.repoName
        );
      }

      // Create deployment
      const deploymentPayload = {
        name: options.name || options.repoName,
        target: options.isPreview ? 'preview' : 'production',
        gitSource: {
          type: 'github',
          repo: `${options.repoOwner}/${options.repoName}`,
          ref: options.branch,
          sha: options.commitSha,
        },
        projectSettings: {
          framework: this.detectFramework(options),
          buildCommand: options.buildCommand,
          outputDirectory: options.outputDirectory,
          installCommand: options.installCommand,
          rootDirectory: options.rootDirectory,
        },
      };

      const deployment = await this.apiRequest<VercelDeployment>(
        '/v13/deployments',
        'POST',
        deploymentPayload
      );

      // Set environment variables if provided
      if (options.envVars && Object.keys(options.envVars).length > 0) {
        await this.setEnvironmentVariables(
          projectId,
          options.isPreview ? 'preview' : 'production',
          options.envVars
        );
      }

      // Wait for deployment to complete
      const finalStatus = await this.waitForDeployment(deployment.uid);

      const durationMs = Date.now() - startTime;

      if (finalStatus.status === 'succeeded') {
        const result: DeployResult = {
          success: true,
          deploymentId: deployment.uid,
          url: `https://${deployment.url}`,
          durationMs,
          metadata: {
            projectId,
            inspectorUrl: deployment.inspectorUrl,
            aliases: deployment.alias,
          },
        };
        if (options.isPreview) {
          result.previewUrl = `https://${deployment.url}`;
        }
        return result;
      } else {
        const result: DeployResult = {
          success: false,
          deploymentId: deployment.uid,
          error: finalStatus.error || 'Deployment failed',
          durationMs,
        };
        if (finalStatus.buildLogs) {
          result.buildLogs = finalStatus.buildLogs;
        }
        return result;
      }
    } catch (error) {
      return this.errorResult(
        error instanceof Error ? error.message : 'Unknown error during deployment',
        'VERCEL_DEPLOY_ERROR'
      );
    }
  }

  /**
   * Get deployment status
   */
  async getStatus(deploymentId: string): Promise<DeploymentStatus> {
    try {
      const deployment = await this.apiRequest<VercelDeployment>(
        `/v13/deployments/${deploymentId}`
      );

      const statusMap: Record<string, DeploymentStatus['status']> = {
        BUILDING: 'building',
        INITIALIZING: 'building',
        QUEUED: 'pending',
        READY: 'succeeded',
        ERROR: 'failed',
        CANCELED: 'cancelled',
      };

      const status: DeploymentStatus = {
        status: statusMap[deployment.readyState] || 'pending',
      };
      if (deployment.url) {
        status.url = `https://${deployment.url}`;
      }
      if (deployment.ready && deployment.createdAt) {
        status.durationMs = deployment.ready - deployment.createdAt;
      }
      return status;
    } catch (error) {
      return {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Failed to get status',
      };
    }
  }

  /**
   * Get deployment URL
   */
  async getDeploymentUrl(deploymentId: string): Promise<string | null> {
    try {
      const deployment = await this.apiRequest<VercelDeployment>(
        `/v13/deployments/${deploymentId}`
      );
      return deployment.url ? `https://${deployment.url}` : null;
    } catch {
      return null;
    }
  }

  /**
   * Get preview URL
   */
  async getPreviewUrl(deploymentId: string): Promise<string | null> {
    return this.getDeploymentUrl(deploymentId);
  }

  /**
   * Get deployment logs
   */
  async getLogs(deploymentId: string, type: 'build' | 'deploy' | 'all' = 'all'): Promise<string> {
    try {
      interface LogEvent {
        type: string;
        text?: string;
        created: number;
      }

      const events = await this.apiRequest<LogEvent[]>(
        `/v2/deployments/${deploymentId}/events`
      );

      return events
        .filter(e => type === 'all' || e.type === type || e.type === 'stdout' || e.type === 'stderr')
        .map(e => `[${new Date(e.created).toISOString()}] ${e.text || ''}`)
        .join('\n');
    } catch (error) {
      return `Failed to get logs: ${error instanceof Error ? error.message : 'Unknown error'}`;
    }
  }

  /**
   * Rollback to a previous deployment
   */
  async rollback(_environmentId: string, targetDeploymentId: string): Promise<DeployResult> {
    try {
      // Get the original deployment
      const original = await this.apiRequest<VercelDeployment>(
        `/v13/deployments/${targetDeploymentId}`
      );

      // Create a new deployment from the same commit
      const deployment = await this.apiRequest<VercelDeployment>(
        '/v13/deployments',
        'POST',
        {
          name: original.name,
          target: 'production',
          deploymentId: targetDeploymentId,
        }
      );

      const finalStatus = await this.waitForDeployment(deployment.uid);

      const result: DeployResult = {
        success: finalStatus.status === 'succeeded',
        deploymentId: deployment.uid,
        url: `https://${deployment.url}`,
      };
      if (finalStatus.status === 'failed' && finalStatus.error) {
        result.error = finalStatus.error;
      }
      return result;
    } catch (error) {
      return this.errorResult(
        error instanceof Error ? error.message : 'Rollback failed',
        'VERCEL_ROLLBACK_ERROR'
      );
    }
  }

  /**
   * Cancel a deployment
   */
  async cancel(deploymentId: string): Promise<boolean> {
    try {
      await this.apiRequest(
        `/v12/deployments/${deploymentId}/cancel`,
        'PATCH'
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete a deployment
   */
  async cleanup(deploymentId: string): Promise<void> {
    try {
      await this.apiRequest(
        `/v13/deployments/${deploymentId}`,
        'DELETE'
      );
    } catch (error) {
      console.error(`[VercelProvider] Failed to cleanup deployment ${deploymentId}:`, error);
    }
  }

  /**
   * Test credentials
   */
  async testCredentials(): Promise<boolean> {
    try {
      await this.apiRequest('/v2/user');
      return true;
    } catch (error) {
      console.error('[VercelProvider] testCredentials failed:', error instanceof Error ? error.message : error);
      return false;
    }
  }

  /**
   * Create a project in Vercel
   */
  async createProject(name: string, repoOwner: string, repoName: string): Promise<string> {
    const project = await this.apiRequest<VercelProject>(
      '/v10/projects',
      'POST',
      {
        name,
        gitRepository: {
          type: 'github',
          repo: `${repoOwner}/${repoName}`,
        },
      }
    );
    return project.id;
  }

  /**
   * Delete a project
   */
  async deleteProject(projectId: string): Promise<void> {
    await this.apiRequest(`/v9/projects/${projectId}`, 'DELETE');
  }

  /**
   * Set environment variables
   */
  async setEnvironmentVariables(
    projectId: string,
    environment: string,
    envVars: Record<string, string>
  ): Promise<void> {
    const envArray = Object.entries(envVars).map(([key, value]) => ({
      key,
      value,
      target: [environment === 'production' ? 'production' : 'preview'],
      type: 'encrypted',
    }));

    // Batch upsert environment variables
    for (const env of envArray) {
      try {
        await this.apiRequest(
          `/v10/projects/${projectId}/env`,
          'POST',
          env
        );
      } catch (error) {
        // If already exists, try to update
        if (error instanceof Error && error.message.includes('already exists')) {
          await this.apiRequest(
            `/v10/projects/${projectId}/env/${env.key}`,
            'PATCH',
            { value: env.value, target: env.target }
          );
        } else {
          throw error;
        }
      }
    }
  }

  /**
   * Find or create a project
   */
  private async findOrCreateProject(
    name: string,
    repoOwner: string,
    repoName: string
  ): Promise<string> {
    try {
      // Try to find existing project
      const project = await this.apiRequest<VercelProject>(`/v9/projects/${name}`);
      return project.id;
    } catch {
      // Create new project
      return this.createProject(name, repoOwner, repoName);
    }
  }

  /**
   * Detect framework from options
   */
  private detectFramework(options: DeployOptions): string | undefined {
    // Vercel auto-detects, but we can provide hints
    const providerConfig = options.providerConfig || {};
    if (providerConfig.framework) {
      return providerConfig.framework as string;
    }

    // Infer from build/output settings
    if (options.outputDirectory === '.next') return 'nextjs';
    if (options.outputDirectory === '.output') return 'nuxtjs';
    if (options.outputDirectory === '.svelte-kit') return 'sveltekit';

    return undefined;
  }
}

// Register the provider
registerProvider('vercel', (credentials) => new VercelProvider(credentials));
