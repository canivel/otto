/**
 * Deployment Providers Index
 * Exports all provider implementations and utilities
 */

// Base interface and utilities
export {
  type DeploymentProvider,
  type DeployOptions,
  type DeployResult,
  type DeploymentStatus,
  type LogStreamCallback,
  type ProviderCredentials,
  type VercelCredentials,
  type RailwayCredentials,
  type SupabaseCredentials,
  type ClerkCredentials,
  type AWSCredentials,
  type GCPCredentials,
  type AzureCredentials,
  type ProviderFactory,
  BaseDeploymentProvider,
  providerRegistry,
  registerProvider,
  createProvider,
} from './base.js';

// Provider implementations
// Import all providers to register them
import './vercel.js';
import './railway.js';
import './supabase.js';
import './clerk.js';
import './awsEcs.js';
import './awsLambda.js';
import './awsS3CloudFront.js';
import './gcpCloudRun.js';
import './gcpFirebase.js';
import './azureAppService.js';
import './azureStaticWebApps.js';

// Re-export individual providers for direct instantiation if needed
export { VercelProvider } from './vercel.js';
export { RailwayProvider } from './railway.js';
export { SupabaseProvider } from './supabase.js';
export { ClerkProvider } from './clerk.js';
export { AWSEcsProvider } from './awsEcs.js';
export { AWSLambdaProvider } from './awsLambda.js';
export { AWSS3CloudFrontProvider } from './awsS3CloudFront.js';
export { GCPCloudRunProvider } from './gcpCloudRun.js';
export { GCPFirebaseProvider } from './gcpFirebase.js';
export { AzureAppServiceProvider } from './azureAppService.js';
export { AzureStaticWebAppsProvider } from './azureStaticWebApps.js';
