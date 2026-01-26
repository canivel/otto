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

export interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string | undefined;
  secretAccessKey: string | undefined;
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
  s3: S3Config;
  // LLM API Keys (OpenAI only - Claude Code CLI uses OAuth, not API keys)
  openaiApiKey: string | undefined;
  // Claude credentials file path (OAuth credentials for Claude Code CLI)
  claudeCredentialsFile: string | undefined;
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
    s3: {
      bucket: getEnvVar('S3_BUCKET', 'otto-agent-artifacts'),
      region: getEnvVar('S3_REGION', 'us-east-1'),
      accessKeyId: getOptionalEnvVar('AWS_ACCESS_KEY_ID'),
      secretAccessKey: getOptionalEnvVar('AWS_SECRET_ACCESS_KEY'),
    },
    // LLM API Keys (OpenAI only - Claude Code CLI uses OAuth, not API keys)
    openaiApiKey: getOptionalEnvVar('OPENAI_API_KEY'),
    // Claude credentials file path (defaults to ~/.claude/.credentials.json)
    claudeCredentialsFile: getOptionalEnvVar('CLAUDE_CREDENTIALS_FILE'),
  };
}

export const config = loadConfig();
