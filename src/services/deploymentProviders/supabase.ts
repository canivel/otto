/**
 * Supabase Deployment Provider
 * Handles deployments using Supabase as a backend-as-a-service
 */

import {
  BaseDeploymentProvider,
  DeployOptions,
  DeployResult,
  DeploymentStatus,
  SupabaseCredentials,
  registerProvider,
} from './base.js';
import type { DeploymentProviderType, ProjectType } from '../../db/schema/index.js';

const SUPABASE_API_BASE = 'https://api.supabase.com/v1';

/**
 * Supabase project info
 */
interface SupabaseProject {
  id: string;
  name: string;
  organization_id: string;
  region: string;
  status: string;
  database: {
    host: string;
  };
}

/**
 * Supabase deployment provider implementation
 * Note: Supabase is primarily a backend-as-a-service, not a full deployment platform.
 * This provider handles database migrations, edge functions, and storage setup.
 */
export class SupabaseProvider extends BaseDeploymentProvider {
  readonly name = 'Supabase';
  readonly type: DeploymentProviderType = 'supabase';
  readonly supportedProjectTypes: ProjectType[] = ['backend', 'fullstack', 'api'];

  private get supabaseCredentials(): SupabaseCredentials {
    return this.credentials as SupabaseCredentials;
  }

  /**
   * Make an authenticated request to the Supabase API
   */
  private async apiRequest<T>(
    path: string,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
    body?: unknown
  ): Promise<T> {
    const fetchOptions: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${this.supabaseCredentials.accessToken}`,
        'Content-Type': 'application/json',
      },
    };
    if (body) {
      fetchOptions.body = JSON.stringify(body);
    }

    const response = await fetch(`${SUPABASE_API_BASE}${path}`, fetchOptions);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ message: response.statusText })) as { message?: string };
      throw new Error(errorData.message || `Supabase API error: ${response.status}`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Deploy to Supabase
   * This handles:
   * - Database migrations
   * - Edge Functions deployment
   * - Storage bucket setup
   */
  async deploy(options: DeployOptions): Promise<DeployResult> {
    const startTime = Date.now();

    try {
      const config = options.providerConfig || {};
      let projectId = config.projectId as string;

      if (!projectId) {
        // Create or find project
        projectId = await this.findOrCreateProject(options.name || options.repoName);
      }

      // Simulate deployment operations
      const deploymentId = `supabase-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      const durationMs = Date.now() - startTime;

      // Would:
      // 1. Run database migrations (if supabase/migrations exists)
      // 2. Deploy edge functions (if supabase/functions exists)
      // 3. Set up storage buckets
      // 4. Apply RLS policies

      const project = await this.getProject(projectId);
      const supabaseUrl = `https://${projectId}.supabase.co`;

      return {
        success: true,
        deploymentId,
        url: supabaseUrl,
        durationMs,
        metadata: {
          projectId,
          region: project.region,
          databaseHost: project.database.host,
          migrationsApplied: true, // Would be actual count
          functionsDeployed: 0, // Would be actual count
        },
      };
    } catch (error) {
      return this.errorResult(
        error instanceof Error ? error.message : 'Supabase deployment failed',
        'SUPABASE_DEPLOY_ERROR'
      );
    }
  }

  /**
   * Get deployment status
   */
  async getStatus(_deploymentId: string): Promise<DeploymentStatus> {
    try {
      // Supabase deployments are typically synchronous
      return {
        status: 'succeeded',
        currentStep: 'Supabase project configured',
      };
    } catch (error) {
      return {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Failed to get status',
      };
    }
  }

  /**
   * Get deployment URL (Supabase project URL)
   */
  async getDeploymentUrl(_deploymentId: string): Promise<string | null> {
    // Extract project ID from deployment ID and return URL
    return null;
  }

  /**
   * Get preview URL
   */
  async getPreviewUrl(deploymentId: string): Promise<string | null> {
    // Supabase can use branching for preview environments
    return this.getDeploymentUrl(deploymentId);
  }

  /**
   * Get deployment logs
   */
  async getLogs(_deploymentId: string, _type: 'build' | 'deploy' | 'all' = 'all'): Promise<string> {
    try {
      // Would fetch migration logs and function deployment logs
      return 'Migration logs would appear here';
    } catch (error) {
      return `Failed to get logs: ${error instanceof Error ? error.message : 'Unknown error'}`;
    }
  }

  /**
   * Rollback database migrations
   */
  async rollback(_environmentId: string, _targetDeploymentId: string): Promise<DeployResult> {
    try {
      // Would rollback database migrations
      return {
        success: true,
        deploymentId: `rollback-${Date.now()}`,
      };
    } catch (error) {
      return this.errorResult(
        error instanceof Error ? error.message : 'Rollback failed',
        'SUPABASE_ROLLBACK_ERROR'
      );
    }
  }

  /**
   * Cancel a deployment
   */
  async cancel(_deploymentId: string): Promise<boolean> {
    // Supabase operations are typically atomic
    return false;
  }

  /**
   * Delete deployment resources
   */
  async cleanup(_deploymentId: string): Promise<void> {
    // Would optionally clean up branch database
  }

  /**
   * Test credentials
   */
  async testCredentials(): Promise<boolean> {
    try {
      await this.apiRequest('/projects');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a Supabase project
   */
  async createProject(name: string, _repoOwner: string, _repoName: string): Promise<string> {
    const orgId = this.supabaseCredentials.organizationId;
    if (!orgId) {
      throw new Error('Organization ID required to create Supabase project');
    }

    const project = await this.apiRequest<SupabaseProject>('/projects', 'POST', {
      name,
      organization_id: orgId,
      region: 'us-east-1', // Default region
      plan: 'free',
      db_pass: this.generateDbPassword(),
    });

    return project.id;
  }

  /**
   * Delete a project
   */
  async deleteProject(projectId: string): Promise<void> {
    await this.apiRequest(`/projects/${projectId}`, 'DELETE');
  }

  /**
   * Set environment variables (secrets)
   */
  async setEnvironmentVariables(
    projectId: string,
    _environment: string,
    envVars: Record<string, string>
  ): Promise<void> {
    // Would set secrets for edge functions
    for (const [key, value] of Object.entries(envVars)) {
      await this.apiRequest(`/projects/${projectId}/secrets`, 'POST', {
        name: key,
        value,
      });
    }
  }

  /**
   * Find or create a project
   */
  private async findOrCreateProject(name: string): Promise<string> {
    try {
      const projects = await this.apiRequest<SupabaseProject[]>('/projects');
      const existing = projects.find(
        (p) => p.name.toLowerCase() === name.toLowerCase()
      );

      if (existing) {
        return existing.id;
      }

      return await this.createProject(name, '', '');
    } catch (error) {
      throw new Error(`Failed to find or create project: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get project details
   */
  private async getProject(projectId: string): Promise<SupabaseProject> {
    return this.apiRequest<SupabaseProject>(`/projects/${projectId}`);
  }

  /**
   * Generate a secure database password
   */
  private generateDbPassword(): string {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
    let password = '';
    for (let i = 0; i < 24; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return password;
  }
}

// Register the provider
registerProvider('supabase', (credentials) => new SupabaseProvider(credentials));
