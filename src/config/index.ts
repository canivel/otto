/**
 * Configuration management
 * Loads and validates environment variables
 */

export interface K8sConfig {
  kubeconfig: string | undefined;
  namespacePrefix: string;
  agentImage: string;
}

export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
}

export interface Config {
  port: number;
  nodeEnv: string;
  isDevelopment: boolean;
  isProduction: boolean;
  isTest: boolean;
  redisUrl: string;
  k8s: K8sConfig;
  stripe: StripeConfig;
}

function getEnvVar(key: string, defaultValue?: string): string {
  const value = process.env[key] ?? defaultValue;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function getOptionalEnvVar(key: string): string | undefined {
  const value = process.env[key];
  return value && value.trim() !== '' ? value : undefined;
}

function getEnvVarAsNumber(key: string, defaultValue?: number): number {
  const value = process.env[key];
  if (value === undefined) {
    if (defaultValue === undefined) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
    return defaultValue;
  }
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new Error(`Environment variable ${key} must be a number, got: ${value}`);
  }
  return parsed;
}

export function loadConfig(): Config {
  const nodeEnv = getEnvVar('NODE_ENV', 'development');

  return {
    port: getEnvVarAsNumber('PORT', 3000),
    nodeEnv,
    isDevelopment: nodeEnv === 'development',
    isProduction: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    redisUrl: getEnvVar('REDIS_URL', 'redis://localhost:6379'),
    k8s: {
      kubeconfig: getOptionalEnvVar('KUBECONFIG'),
      namespacePrefix: getEnvVar('K8S_NAMESPACE_PREFIX', 'otto-org-'),
      agentImage: getEnvVar('K8S_AGENT_IMAGE', 'otto-agent-runner:latest'),
    },
    stripe: {
      secretKey: getEnvVar('STRIPE_SECRET_KEY', ''),
      webhookSecret: getEnvVar('STRIPE_WEBHOOK_SECRET', ''),
    },
  };
}

export const config = loadConfig();
