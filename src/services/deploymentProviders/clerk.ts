/**
 * Clerk Deployment Provider
 *
 * Clerk is an authentication provider, not a traditional deployment provider.
 * This implementation focuses on:
 * - Validating Clerk API credentials
 * - Managing Clerk-related environment variables
 * - Providing Clerk configuration for deployment
 *
 * Clerk doesn't deploy applications - it provides authentication services.
 * The "deployment" here refers to configuring Clerk credentials for your app.
 */

import {
  BaseDeploymentProvider,
  type ClerkCredentials,
  type DeployOptions,
  type DeployResult,
  type DeploymentStatus,
  registerProvider,
} from './base.js';
import type { ProjectType } from '../../db/schema/index.js';
import logger from '../../utils/logger.js';

/**
 * Clerk Provider Implementation
 *
 * Unlike hosting providers, Clerk is an auth service.
 * This provider:
 * - Validates API keys
 * - Helps set up environment variables
 * - Provides configuration guidance
 */
export class ClerkProvider extends BaseDeploymentProvider {
  readonly name = 'Clerk';
  readonly type = 'clerk' as const;
  readonly supportedProjectTypes: ProjectType[] = ['frontend', 'backend', 'fullstack', 'api'];

  private clerkCredentials: ClerkCredentials;

  constructor(credentials: ClerkCredentials) {
    super(credentials);
    this.clerkCredentials = credentials;
  }

  /**
   * Deploy is not applicable for Clerk (it's an auth service, not hosting)
   * This method will return information about how to integrate Clerk
   */
  async deploy(options: DeployOptions): Promise<DeployResult> {
    logger.info('[ClerkProvider] Deploy called - Clerk is an auth provider, not hosting', {
      name: options.name,
    });

    // Clerk doesn't deploy - return success with integration info
    return {
      success: true,
      deploymentId: `clerk-config-${Date.now()}`,
      metadata: {
        provider: 'clerk',
        type: 'authentication',
        note: 'Clerk is an authentication provider. Add the environment variables to your hosting provider.',
        requiredEnvVars: {
          NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: this.clerkCredentials.publishableKey,
          CLERK_SECRET_KEY: '[SET IN DEPLOYMENT SECRETS]',
        },
        optionalEnvVars: {
          NEXT_PUBLIC_CLERK_SIGN_IN_URL: '/sign-in',
          NEXT_PUBLIC_CLERK_SIGN_UP_URL: '/sign-up',
          NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL: '/',
          NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL: '/',
        },
      },
    };
  }

  /**
   * Get status - always returns "configured" since Clerk is always available
   */
  async getStatus(_deploymentId: string): Promise<DeploymentStatus> {
    const isValid = await this.testCredentials();
    return {
      status: isValid ? 'succeeded' : 'failed',
      currentStep: isValid ? 'Clerk credentials verified' : 'Clerk credentials invalid',
    };
  }

  /**
   * Clerk dashboard URL
   */
  async getDeploymentUrl(_deploymentId: string): Promise<string | null> {
    return 'https://dashboard.clerk.com';
  }

  /**
   * No preview URL for Clerk
   */
  async getPreviewUrl(_deploymentId: string): Promise<string | null> {
    return null;
  }

  /**
   * Get configuration logs/info
   */
  async getLogs(_deploymentId: string, _type?: 'build' | 'deploy' | 'all'): Promise<string> {
    return `Clerk Authentication Provider
=====================================

Clerk is configured for this project.

Required Environment Variables:
- NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: ${this.clerkCredentials.publishableKey.substring(0, 20)}...
- CLERK_SECRET_KEY: [configured in secrets]

Add these to your hosting provider's environment variables.

Dashboard: https://dashboard.clerk.com
Docs: https://clerk.com/docs
`;
  }

  /**
   * Rollback not applicable for Clerk
   */
  async rollback(_environmentId: string, _targetDeploymentId: string): Promise<DeployResult> {
    return {
      success: true,
      deploymentId: `clerk-config-${Date.now()}`,
      metadata: {
        note: 'Clerk configuration does not support rollback. Reconfigure credentials if needed.',
      },
    };
  }

  /**
   * Cancel not applicable for Clerk
   */
  async cancel(_deploymentId: string): Promise<boolean> {
    return true;
  }

  /**
   * Cleanup not applicable for Clerk
   */
  async cleanup(_deploymentId: string): Promise<void> {
    // Nothing to cleanup for Clerk
  }

  /**
   * Test Clerk API credentials
   */
  async testCredentials(): Promise<boolean> {
    try {
      // Validate key format
      if (!this.clerkCredentials.secretKey || !this.clerkCredentials.publishableKey) {
        return false;
      }

      // Check key prefixes
      const validSecretPrefix = this.clerkCredentials.secretKey.startsWith('sk_live_') ||
                                this.clerkCredentials.secretKey.startsWith('sk_test_');
      const validPublishablePrefix = this.clerkCredentials.publishableKey.startsWith('pk_live_') ||
                                     this.clerkCredentials.publishableKey.startsWith('pk_test_');

      if (!validSecretPrefix || !validPublishablePrefix) {
        logger.warn('[ClerkProvider] Invalid key prefix format');
        return false;
      }

      // Test API call to Clerk
      const response = await fetch('https://api.clerk.com/v1/clients', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.clerkCredentials.secretKey}`,
          'Content-Type': 'application/json',
        },
      });

      // 401 means invalid credentials
      // 200 or other 4xx (like 404) means credentials are valid
      if (response.status === 401) {
        logger.warn('[ClerkProvider] Invalid Clerk credentials');
        return false;
      }

      logger.info('[ClerkProvider] Clerk credentials validated successfully');
      return true;
    } catch (error) {
      logger.error('[ClerkProvider] Error testing credentials', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return false;
    }
  }

  /**
   * Get the required environment variables for Clerk integration
   */
  getRequiredEnvVars(): Record<string, string> {
    return {
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: this.clerkCredentials.publishableKey,
      // Secret key should be set separately in deployment secrets
    };
  }

  /**
   * Get optional environment variables for Clerk
   */
  getOptionalEnvVars(): Record<string, string> {
    return {
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: '/sign-in',
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: '/sign-up',
      NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL: '/',
      NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL: '/',
    };
  }
}

/**
 * Factory function to create a Clerk provider instance
 */
export function createClerkProvider(credentials: ClerkCredentials): ClerkProvider {
  return new ClerkProvider(credentials);
}

// Register the provider
registerProvider('clerk', (credentials) => createClerkProvider(credentials as ClerkCredentials));
