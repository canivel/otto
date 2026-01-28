/**
 * Railway Deployment Provider
 * Handles deployments to Railway platform
 */

import {
  BaseDeploymentProvider,
  DeployOptions,
  DeployResult,
  DeploymentStatus,
  RailwayCredentials,
  registerProvider,
} from './base.js';
import type { DeploymentProviderType, ProjectType } from '../../db/schema/index.js';

const RAILWAY_API_BASE = 'https://backboard.railway.app/graphql/v2';

/**
 * Railway GraphQL response types
 */
interface RailwayProject {
  id: string;
  name: string;
  services: {
    edges: Array<{
      node: {
        id: string;
        name: string;
      };
    }>;
  };
}

interface RailwayDeployment {
  id: string;
  status: 'BUILDING' | 'DEPLOYING' | 'SUCCESS' | 'FAILED' | 'CRASHED' | 'REMOVED' | 'INITIALIZING';
  url?: string;
  createdAt: string;
  staticUrl?: string;
}

interface RailwayEnvironment {
  id: string;
  name: string;
}

/**
 * Railway deployment provider implementation
 */
export class RailwayProvider extends BaseDeploymentProvider {
  readonly name = 'Railway';
  readonly type: DeploymentProviderType = 'railway';
  readonly supportedProjectTypes: ProjectType[] = ['frontend', 'backend', 'fullstack', 'api'];

  private get token(): string {
    return (this.credentials as RailwayCredentials).token;
  }

  /**
   * Execute a GraphQL query against Railway API
   */
  private async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const response = await fetch(RAILWAY_API_BASE, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      throw new Error(`Railway API error: ${response.status} ${response.statusText}`);
    }

    const result = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };

    if (result.errors && result.errors.length > 0) {
      const firstError = result.errors[0];
      if (firstError) {
        throw new Error(firstError.message);
      }
    }

    return result.data as T;
  }

  /**
   * Deploy to Railway
   */
  async deploy(options: DeployOptions): Promise<DeployResult> {
    const startTime = Date.now();

    try {
      // Get or create project
      let projectId = options.providerConfig?.projectId as string | undefined;
      let serviceId = options.providerConfig?.serviceId as string | undefined;
      let environmentId = options.providerConfig?.environmentId as string | undefined;

      if (!projectId) {
        projectId = await this.findOrCreateProject(options.name || options.repoName);
      }

      if (!serviceId) {
        serviceId = await this.findOrCreateService(projectId, options.repoName);
      }

      if (!environmentId) {
        environmentId = await this.getDefaultEnvironment(projectId);
      }

      // Trigger deployment via GitHub connection
      const deployment = await this.triggerDeployment(
        projectId,
        serviceId,
        environmentId,
        options
      );

      // Set environment variables if provided
      if (options.envVars && Object.keys(options.envVars).length > 0) {
        await this.setEnvironmentVariables(projectId, serviceId, options.envVars);
      }

      // Wait for deployment to complete
      const finalStatus = await this.waitForDeployment(deployment.id);
      const durationMs = Date.now() - startTime;

      if (finalStatus.status === 'succeeded') {
        const result: DeployResult = {
          success: true,
          deploymentId: deployment.id,
          durationMs,
          metadata: {
            projectId,
            serviceId,
            environmentId,
          },
        };
        if (finalStatus.url) {
          result.url = finalStatus.url;
        }
        if (options.isPreview && finalStatus.url) {
          result.previewUrl = finalStatus.url;
        }
        return result;
      } else {
        const result: DeployResult = {
          success: false,
          deploymentId: deployment.id,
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
        'RAILWAY_DEPLOY_ERROR'
      );
    }
  }

  /**
   * Get deployment status
   */
  async getStatus(deploymentId: string): Promise<DeploymentStatus> {
    try {
      const query = `
        query GetDeployment($id: String!) {
          deployment(id: $id) {
            id
            status
            url
            staticUrl
            createdAt
          }
        }
      `;

      const data = await this.graphql<{ deployment: RailwayDeployment }>(query, {
        id: deploymentId,
      });

      const statusMap: Record<string, DeploymentStatus['status']> = {
        BUILDING: 'building',
        DEPLOYING: 'deploying',
        SUCCESS: 'succeeded',
        FAILED: 'failed',
        CRASHED: 'failed',
        REMOVED: 'cancelled',
        INITIALIZING: 'pending',
      };

      const status: DeploymentStatus = {
        status: statusMap[data.deployment.status] || 'pending',
      };

      const deploymentUrl = data.deployment.url || data.deployment.staticUrl;
      if (deploymentUrl) {
        status.url = deploymentUrl;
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
    const status = await this.getStatus(deploymentId);
    return status.url || null;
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
  async getLogs(deploymentId: string, _type: 'build' | 'deploy' | 'all' = 'all'): Promise<string> {
    try {
      const query = `
        query GetDeploymentLogs($id: String!) {
          deploymentLogs(deploymentId: $id, limit: 1000) {
            message
            timestamp
            severity
          }
        }
      `;

      const data = await this.graphql<{
        deploymentLogs: Array<{ message: string; timestamp: string; severity: string }>;
      }>(query, { id: deploymentId });

      return data.deploymentLogs
        .map((log) => `[${log.timestamp}] [${log.severity}] ${log.message}`)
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
      const mutation = `
        mutation RollbackDeployment($deploymentId: String!) {
          deploymentRollback(input: { deploymentId: $deploymentId }) {
            id
            status
          }
        }
      `;

      const data = await this.graphql<{
        deploymentRollback: RailwayDeployment;
      }>(mutation, { deploymentId: targetDeploymentId });

      const finalStatus = await this.waitForDeployment(data.deploymentRollback.id);

      const result: DeployResult = {
        success: finalStatus.status === 'succeeded',
        deploymentId: data.deploymentRollback.id,
      };

      if (finalStatus.url) {
        result.url = finalStatus.url;
      }
      if (finalStatus.status === 'failed' && finalStatus.error) {
        result.error = finalStatus.error;
      }

      return result;
    } catch (error) {
      return this.errorResult(
        error instanceof Error ? error.message : 'Rollback failed',
        'RAILWAY_ROLLBACK_ERROR'
      );
    }
  }

  /**
   * Cancel a deployment
   */
  async cancel(deploymentId: string): Promise<boolean> {
    try {
      const mutation = `
        mutation CancelDeployment($id: String!) {
          deploymentCancel(id: $id)
        }
      `;

      await this.graphql(mutation, { id: deploymentId });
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
      const mutation = `
        mutation DeleteDeployment($id: String!) {
          deploymentRemove(id: $id)
        }
      `;

      await this.graphql(mutation, { id: deploymentId });
    } catch (error) {
      console.error(`[RailwayProvider] Failed to cleanup deployment ${deploymentId}:`, error);
    }
  }

  /**
   * Test credentials
   */
  async testCredentials(): Promise<boolean> {
    try {
      const query = `
        query Me {
          me {
            id
            email
          }
        }
      `;

      await this.graphql(query);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a project in Railway
   */
  async createProject(name: string, repoOwner: string, repoName: string): Promise<string> {
    const mutation = `
      mutation CreateProject($input: ProjectCreateInput!) {
        projectCreate(input: $input) {
          id
          name
        }
      }
    `;

    const data = await this.graphql<{ projectCreate: RailwayProject }>(mutation, {
      input: {
        name,
        repo: {
          fullRepoName: `${repoOwner}/${repoName}`,
        },
      },
    });

    return data.projectCreate.id;
  }

  /**
   * Delete a project
   */
  async deleteProject(projectId: string): Promise<void> {
    const mutation = `
      mutation DeleteProject($id: String!) {
        projectDelete(id: $id)
      }
    `;

    await this.graphql(mutation, { id: projectId });
  }

  /**
   * Set environment variables
   */
  async setEnvironmentVariables(
    projectId: string,
    serviceId: string,
    envVars: Record<string, string>
  ): Promise<void> {
    const mutation = `
      mutation UpsertVariables($input: VariableCollectionUpsertInput!) {
        variableCollectionUpsert(input: $input)
      }
    `;

    await this.graphql(mutation, {
      input: {
        projectId,
        serviceId,
        variables: envVars,
      },
    });
  }

  /**
   * Find or create a project
   */
  private async findOrCreateProject(name: string): Promise<string> {
    try {
      const query = `
        query GetProjects {
          projects {
            edges {
              node {
                id
                name
              }
            }
          }
        }
      `;

      const data = await this.graphql<{
        projects: { edges: Array<{ node: { id: string; name: string } }> };
      }>(query);

      const existing = data.projects.edges.find(
        (e) => e.node.name.toLowerCase() === name.toLowerCase()
      );

      if (existing) {
        return existing.node.id;
      }

      // Create new project
      const createMutation = `
        mutation CreateProject($input: ProjectCreateInput!) {
          projectCreate(input: $input) {
            id
          }
        }
      `;

      const createData = await this.graphql<{ projectCreate: { id: string } }>(createMutation, {
        input: { name },
      });

      return createData.projectCreate.id;
    } catch (error) {
      throw new Error(
        `Failed to find or create project: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Find or create a service within a project
   */
  private async findOrCreateService(projectId: string, name: string): Promise<string> {
    const query = `
      query GetProject($id: String!) {
        project(id: $id) {
          services {
            edges {
              node {
                id
                name
              }
            }
          }
        }
      }
    `;

    const data = await this.graphql<{ project: RailwayProject }>(query, { id: projectId });

    const existing = data.project.services.edges.find(
      (e) => e.node.name.toLowerCase() === name.toLowerCase()
    );

    if (existing) {
      return existing.node.id;
    }

    // Create new service
    const createMutation = `
      mutation CreateService($input: ServiceCreateInput!) {
        serviceCreate(input: $input) {
          id
        }
      }
    `;

    const createData = await this.graphql<{ serviceCreate: { id: string } }>(createMutation, {
      input: { projectId, name },
    });

    return createData.serviceCreate.id;
  }

  /**
   * Get default environment for a project
   */
  private async getDefaultEnvironment(projectId: string): Promise<string> {
    const query = `
      query GetEnvironments($projectId: String!) {
        environments(projectId: $projectId) {
          edges {
            node {
              id
              name
            }
          }
        }
      }
    `;

    const data = await this.graphql<{
      environments: { edges: Array<{ node: RailwayEnvironment }> };
    }>(query, { projectId });

    // Find production or first environment
    const prodEnv = data.environments.edges.find(
      (e) => e.node.name.toLowerCase() === 'production'
    );

    if (prodEnv) {
      return prodEnv.node.id;
    }

    const firstEnv = data.environments.edges[0];
    if (firstEnv) {
      return firstEnv.node.id;
    }

    throw new Error('No environments found for project');
  }

  /**
   * Trigger a deployment
   */
  private async triggerDeployment(
    _projectId: string,
    serviceId: string,
    environmentId: string,
    _options: DeployOptions
  ): Promise<RailwayDeployment> {
    const mutation = `
      mutation DeployService($input: ServiceInstanceDeployInput!) {
        serviceInstanceDeploy(input: $input)
      }
    `;

    const deployResult = await this.graphql<{ serviceInstanceDeploy: string }>(mutation, {
      input: {
        serviceId,
        environmentId,
      },
    });

    // Get the deployment that was just created
    const query = `
      query GetLatestDeployment($serviceId: String!, $environmentId: String!) {
        deployments(first: 1, input: { serviceId: $serviceId, environmentId: $environmentId }) {
          edges {
            node {
              id
              status
              url
              createdAt
            }
          }
        }
      }
    `;

    const data = await this.graphql<{
      deployments: { edges: Array<{ node: RailwayDeployment }> };
    }>(query, { serviceId, environmentId });

    const firstDeployment = data.deployments.edges[0];
    if (firstDeployment) {
      return firstDeployment.node;
    }

    // Fallback with minimal deployment info
    return {
      id: deployResult.serviceInstanceDeploy,
      status: 'INITIALIZING',
      createdAt: new Date().toISOString(),
    };
  }
}

// Register the provider
registerProvider('railway', (credentials) => new RailwayProvider(credentials));
