/**
 * Kubernetes service
 * Manages Kubernetes pods for isolated agent execution
 */

import * as k8s from '@kubernetes/client-node';
import { Readable } from 'stream';
import { config } from '../config/index.js';
import {
  getClaudeCredentialsJson,
  markCredentialsUsed,
} from './claudeAuthService.js';

/**
 * Pod status type
 */
export type PodStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'unknown';

/**
 * Pod info returned by status queries
 */
export interface PodInfo {
  name: string;
  namespace: string;
  status: PodStatus;
  phase: string;
  startTime?: Date;
  containerStatuses?: {
    name: string;
    ready: boolean;
    state: 'waiting' | 'running' | 'terminated';
    reason?: string;
    exitCode?: number;
  }[];
}

/**
 * Options for creating a run pod
 */
export interface CreateRunPodOptions {
  runId: string;
  orgId: string;
  projectId: string;
  storyId: string | null;
  storyTitle?: string;
  agent: string;
  repoUrl: string;
  branch?: string;
  prompt: string;
  envVars?: Record<string, string>;
}

/**
 * Resource limits for pods
 */
export interface ResourceLimits {
  cpuRequest?: string;
  cpuLimit?: string;
  memoryRequest?: string;
  memoryLimit?: string;
}

/**
 * Default resource limits for agent pods
 */
const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  cpuRequest: '500m',
  cpuLimit: '2000m',
  memoryRequest: '512Mi',
  memoryLimit: '4Gi',
};

/**
 * Kubernetes API clients singleton
 */
let kubeConfig: k8s.KubeConfig | null = null;
let coreApi: k8s.CoreV1Api | null = null;

/**
 * Initialize Kubernetes client
 * Supports both kubeconfig file and in-cluster configuration
 *
 * @returns Initialized KubeConfig
 */
export function initKubeClient(): k8s.KubeConfig {
  if (kubeConfig) {
    return kubeConfig;
  }

  kubeConfig = new k8s.KubeConfig();

  if (config.k8s.kubeconfig) {
    // Load from specified kubeconfig file
    kubeConfig.loadFromFile(config.k8s.kubeconfig);
  } else {
    try {
      // Try in-cluster config first (when running in K8s)
      kubeConfig.loadFromCluster();
    } catch {
      // Fall back to default kubeconfig location
      kubeConfig.loadFromDefault();
    }
  }

  return kubeConfig;
}

/**
 * Get Kubernetes Core API client
 *
 * @returns CoreV1Api client
 */
export function getCoreApi(): k8s.CoreV1Api {
  if (coreApi) {
    return coreApi;
  }

  const kc = initKubeClient();
  coreApi = kc.makeApiClient(k8s.CoreV1Api);
  return coreApi;
}

/**
 * Reset client state (primarily for testing)
 */
export function resetK8sClient(): void {
  kubeConfig = null;
  coreApi = null;
}

/**
 * Get namespace name for an organization
 * Uses a prefix to create isolated namespaces per org
 *
 * @param orgId - Organization ID
 * @returns Namespace name
 */
export function getOrgNamespace(orgId: string): string {
  // Create a valid K8s namespace name: lowercase, alphanumeric, max 63 chars
  const sanitizedOrgId = orgId.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  return `${config.k8s.namespacePrefix}${sanitizedOrgId}`;
}

/**
 * Claude credentials secret name
 */
const CLAUDE_CREDENTIALS_SECRET = 'claude-credentials';

/**
 * Ensure Claude credentials secret exists in namespace
 * This mounts the OAuth credentials needed for Claude Code CLI
 *
 * @param namespace - K8s namespace
 * @param credentials - Claude credentials JSON string
 */
export async function ensureClaudeCredentialsSecret(
  namespace: string,
  credentials: string
): Promise<void> {
  const api = getCoreApi();
  const secretName = CLAUDE_CREDENTIALS_SECRET;

  const secretBody: k8s.V1Secret = {
    metadata: {
      name: secretName,
      namespace,
      labels: {
        'ottoagent.dev/managed-by': 'otto-agent',
        'ottoagent.dev/component': 'claude-credentials',
      },
    },
    type: 'Opaque',
    stringData: {
      '.credentials.json': credentials,
    },
  };

  try {
    // Try to get existing secret
    await api.readNamespacedSecret({ name: secretName, namespace });
    // Secret exists, update it
    await api.replaceNamespacedSecret({
      name: secretName,
      namespace,
      body: secretBody,
    });
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      // Create new secret
      await api.createNamespacedSecret({
        namespace,
        body: secretBody,
      });
    } else {
      throw error;
    }
  }
}

/**
 * Check if Claude credentials secret exists in namespace
 */
export async function hasClaudeCredentialsSecret(namespace: string): Promise<boolean> {
  const api = getCoreApi();
  try {
    await api.readNamespacedSecret({ name: CLAUDE_CREDENTIALS_SECRET, namespace });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensure Claude credentials secret exists using database credentials
 * This is the SaaS-friendly version that reads from the database
 *
 * @param namespace - K8s namespace
 * @param orgId - Organization ID to lookup credentials
 * @throws Error if no credentials found for organization
 */
export async function ensureClaudeCredentialsSecretFromDb(
  namespace: string,
  orgId: string
): Promise<void> {
  // Get credentials from database
  const credentialsJson = await getClaudeCredentialsJson(orgId);
  if (!credentialsJson) {
    throw new Error(
      'Claude credentials not configured for this organization. ' +
      'Please authenticate in Settings → Claude Auth.'
    );
  }

  // Create/update the K8s secret
  await ensureClaudeCredentialsSecret(namespace, credentialsJson);

  // Mark credentials as used
  await markCredentialsUsed(orgId);
}

/**
 * Ensure namespace exists for an organization
 * Creates the namespace if it doesn't exist
 *
 * @param orgId - Organization ID
 * @returns Namespace name
 */
export async function ensureOrgNamespace(orgId: string): Promise<string> {
  const api = getCoreApi();
  const namespace = getOrgNamespace(orgId);

  try {
    await api.readNamespace({ name: namespace });
    // Namespace exists
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      // Create namespace
      await api.createNamespace({
        body: {
          metadata: {
            name: namespace,
            labels: {
              'ottoagent.dev/org-id': orgId,
              'ottoagent.dev/managed-by': 'otto-agent',
            },
          },
        },
      });
    } else {
      throw error;
    }
  }

  return namespace;
}

/**
 * Generate a unique pod name for a run
 *
 * @param runId - Run ID
 * @returns Valid K8s pod name
 */
export function generatePodName(runId: string): string {
  // K8s pod names must be lowercase, alphanumeric, max 63 chars
  const sanitizedRunId = runId.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 50);
  return `run-${sanitizedRunId}`;
}

/**
 * Create a pod for running an agent
 * The pod includes: cloned repo volume, agent CLI, resource limits
 *
 * @param options - Pod creation options
 * @param resourceLimits - Optional resource limits (defaults provided)
 * @returns Pod name for tracking
 */
export async function createRunPod(
  options: CreateRunPodOptions,
  resourceLimits: ResourceLimits = DEFAULT_RESOURCE_LIMITS
): Promise<string> {
  const {
    runId,
    orgId,
    projectId,
    storyId,
    storyTitle,
    agent,
    repoUrl,
    branch = 'main',
    prompt,
    envVars = {},
  } = options;

  const api = getCoreApi();
  const namespace = await ensureOrgNamespace(orgId);
  const podName = generatePodName(runId);

  // Build environment variables for the pod
  const containerEnv: k8s.V1EnvVar[] = [
    { name: 'RUN_ID', value: runId },
    { name: 'PROJECT_ID', value: projectId },
    { name: 'STORY_ID', value: storyId ?? '' },
    { name: 'STORY_TITLE', value: storyTitle ?? '' },
    { name: 'AGENT', value: agent },
    { name: 'REPO_URL', value: repoUrl },
    { name: 'BRANCH', value: branch },
    { name: 'PROMPT', value: prompt },
    ...Object.entries(envVars).map(([key, value]) => ({ name: key, value })),
  ];

  // Pod specification
  const podSpec: k8s.V1Pod = {
    metadata: {
      name: podName,
      namespace,
      labels: {
        'ottoagent.dev/run-id': runId,
        'ottoagent.dev/project-id': projectId,
        'ottoagent.dev/org-id': orgId,
        'ottoagent.dev/managed-by': 'otto-agent',
        'ottoagent.dev/component': 'agent-runner',
      },
    },
    spec: {
      restartPolicy: 'Never', // Pods are ephemeral, run once
      terminationGracePeriodSeconds: 30,
      containers: [
        {
          name: 'agent-runner',
          image: config.k8s.agentImage,
          // Use 'Never' for local development with kind/minikube
          // Use 'IfNotPresent' or 'Always' for production with container registry
          imagePullPolicy: config.isDevelopment ? 'Never' : 'IfNotPresent',
          env: containerEnv,
          resources: {
            requests: {
              cpu: resourceLimits.cpuRequest ?? DEFAULT_RESOURCE_LIMITS.cpuRequest!,
              memory: resourceLimits.memoryRequest ?? DEFAULT_RESOURCE_LIMITS.memoryRequest!,
            },
            limits: {
              cpu: resourceLimits.cpuLimit ?? DEFAULT_RESOURCE_LIMITS.cpuLimit!,
              memory: resourceLimits.memoryLimit ?? DEFAULT_RESOURCE_LIMITS.memoryLimit!,
            },
          },
          volumeMounts: [
            {
              name: 'workspace',
              mountPath: '/workspace',
            },
            // Mount Claude credentials file for CLI authentication
            // Uses subPath to mount only the credentials file, allowing CLI to create other files
            {
              name: 'claude-credentials',
              mountPath: '/home/agent/.claude/.credentials.json',
              subPath: '.credentials.json',
              readOnly: true,
            },
          ],
          workingDir: '/workspace',
        },
      ],
      volumes: [
        {
          name: 'workspace',
          emptyDir: {
            sizeLimit: '10Gi',
          },
        },
        // Claude credentials secret volume
        // Contains .credentials.json with OAuth tokens
        {
          name: 'claude-credentials',
          secret: {
            secretName: CLAUDE_CREDENTIALS_SECRET,
            optional: true, // Don't fail if secret doesn't exist (for OpenAI agent)
          },
        },
      ],
      // Security context for isolation
      // Note: uid/gid 1001 matches the 'agent' user created in the Dockerfile
      securityContext: {
        runAsNonRoot: true,
        runAsUser: 1001,
        runAsGroup: 1001,
        fsGroup: 1001,
      },
    },
  };

  try {
    await api.createNamespacedPod({
      namespace,
      body: podSpec,
    });

    return podName;
  } catch (error) {
    // K8s client may throw HttpError with different formats
    const err = error as Error & {
      response?: { statusCode?: number; body?: { message?: string; code?: number; reason?: string } };
      statusCode?: number;
      body?: { message?: string; code?: number; reason?: string } | string;
    };

    // Try multiple ways to detect 409 Conflict
    const statusCode = err.response?.statusCode ?? err.statusCode;
    const bodyCode = typeof err.body === 'object' ? err.body?.code : undefined;
    const bodyReason = typeof err.body === 'object' ? err.body?.reason : undefined;
    const bodyStr = typeof err.body === 'string' ? err.body : '';

    const is409 =
      statusCode === 409 ||
      bodyCode === 409 ||
      bodyReason === 'AlreadyExists' ||
      bodyStr.includes('"code":409') ||
      bodyStr.includes('AlreadyExists');

    // Handle 409 Conflict - pod already exists
    if (is409) {
      console.log(`[K8sService] Pod ${podName} already exists, checking status...`);

      // Check if the existing pod is in a terminal state
      const existingPod = await getPodStatus(podName, namespace);

      if (existingPod) {
        // If pod is in a terminal state (succeeded/failed), delete it and retry
        if (existingPod.status === 'succeeded' || existingPod.status === 'failed') {
          console.log(`[K8sService] Existing pod ${podName} is in terminal state (${existingPod.status}), deleting and recreating...`);
          await deletePod(podName, namespace);

          // Wait a moment for deletion to complete
          await new Promise((resolve) => setTimeout(resolve, 1000));

          // Retry pod creation
          await api.createNamespacedPod({
            namespace,
            body: podSpec,
          });

          return podName;
        }

        // If pod is still running or pending, return its name (we'll monitor it)
        console.log(`[K8sService] Pod ${podName} already exists in state: ${existingPod.status}, reusing...`);
        return podName;
      }
    }

    const message =
      err.response?.body?.message ??
      (typeof err.body === 'object' ? err.body?.message : undefined) ??
      err.message;
    throw new Error(`Failed to create pod: ${message}`);
  }
}

/**
 * Map K8s pod phase to our PodStatus
 *
 * @param phase - K8s pod phase
 * @returns PodStatus
 */
function mapPodPhaseToStatus(phase: string | undefined): PodStatus {
  switch (phase?.toLowerCase()) {
    case 'pending':
      return 'pending';
    case 'running':
      return 'running';
    case 'succeeded':
      return 'succeeded';
    case 'failed':
      return 'failed';
    default:
      return 'unknown';
  }
}

/**
 * Get pod status
 *
 * @param podName - Pod name
 * @param namespace - Namespace (or orgId to derive namespace)
 * @returns Pod info or null if not found
 */
export async function getPodStatus(
  podName: string,
  namespace: string
): Promise<PodInfo | null> {
  const api = getCoreApi();

  // If namespace looks like an orgId, convert it
  const actualNamespace = namespace.startsWith(config.k8s.namespacePrefix)
    ? namespace
    : getOrgNamespace(namespace);

  try {
    const response = await api.readNamespacedPod({
      name: podName,
      namespace: actualNamespace,
    });

    const pod = response;
    const status = pod.status;

    // Build the result object, only including optional properties if they have values
    const result: PodInfo = {
      name: pod.metadata?.name ?? podName,
      namespace: actualNamespace,
      status: mapPodPhaseToStatus(status?.phase),
      phase: status?.phase ?? 'Unknown',
    };

    if (status?.startTime) {
      result.startTime = new Date(status.startTime);
    }

    if (status?.containerStatuses) {
      result.containerStatuses = status.containerStatuses.map((cs) => {
        let state: 'waiting' | 'running' | 'terminated' = 'waiting';
        let reason: string | undefined = undefined;
        let exitCode: number | undefined = undefined;

        if (cs.state?.running) {
          state = 'running';
        } else if (cs.state?.terminated) {
          state = 'terminated';
          reason = cs.state.terminated.reason || undefined;
          exitCode = cs.state.terminated.exitCode !== undefined ? cs.state.terminated.exitCode : undefined;
        } else if (cs.state?.waiting) {
          reason = cs.state.waiting.reason || undefined;
        }

        const containerResult: {
          name: string;
          ready: boolean;
          state: 'waiting' | 'running' | 'terminated';
          reason?: string;
          exitCode?: number;
        } = {
          name: cs.name,
          ready: cs.ready,
          state,
        };

        if (reason !== undefined) {
          containerResult.reason = reason;
        }
        if (exitCode !== undefined) {
          containerResult.exitCode = exitCode;
        }

        return containerResult;
      });
    }

    return result;
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Get pod logs
 * Returns a readable stream for streaming logs
 *
 * @param podName - Pod name
 * @param namespace - Namespace (or orgId)
 * @param options - Log options
 * @returns Readable stream of logs or null if pod not found
 */
export async function getPodLogs(
  podName: string,
  namespace: string,
  options: {
    follow?: boolean;
    tailLines?: number;
    sinceSeconds?: number;
    container?: string;
  } = {}
): Promise<Readable | null> {
  const api = getCoreApi();

  // If namespace looks like an orgId, convert it
  const actualNamespace = namespace.startsWith(config.k8s.namespacePrefix)
    ? namespace
    : getOrgNamespace(namespace);

  const {
    follow = false,
    tailLines,
    sinceSeconds,
    container = 'agent-runner',
  } = options;

  try {
    // Build the request parameters, only including defined values
    const params: {
      name: string;
      namespace: string;
      container: string;
      follow: boolean;
      tailLines?: number;
      sinceSeconds?: number;
    } = {
      name: podName,
      namespace: actualNamespace,
      container,
      follow,
    };

    if (tailLines !== undefined) {
      params.tailLines = tailLines;
    }
    if (sinceSeconds !== undefined) {
      params.sinceSeconds = sinceSeconds;
    }

    const response = await api.readNamespacedPodLog(params);

    // Convert the response to a readable stream
    // The response is a string, so we create a simple readable stream
    const stream = new Readable({
      read(): void {},
    });

    // For non-follow mode, push the entire log content
    if (!follow) {
      stream.push(response);
      stream.push(null);
    }

    return stream;
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Stream pod logs using the K8s log API with follow
 * Returns an async generator for streaming logs
 *
 * @param podName - Pod name
 * @param namespace - Namespace (or orgId)
 * @param options - Log options
 * @yields Log lines
 */
export async function* streamPodLogs(
  podName: string,
  namespace: string,
  options: {
    tailLines?: number;
    sinceSeconds?: number;
    container?: string;
  } = {}
): AsyncGenerator<string, void, unknown> {
  const kc = initKubeClient();
  const log = new k8s.Log(kc);

  // If namespace looks like an orgId, convert it
  const actualNamespace = namespace.startsWith(config.k8s.namespacePrefix)
    ? namespace
    : getOrgNamespace(namespace);

  const { tailLines, sinceSeconds, container = 'agent-runner' } = options;

  // Create a PassThrough stream which is both Readable and Writable
  const { PassThrough } = await import('stream');
  const logStream = new PassThrough();

  try {
    // Build options, only including defined values
    const logOptions: { follow: boolean; tailLines?: number; sinceSeconds?: number } = {
      follow: true,
    };
    if (tailLines !== undefined) {
      logOptions.tailLines = tailLines;
    }
    if (sinceSeconds !== undefined) {
      logOptions.sinceSeconds = sinceSeconds;
    }

    await log.log(
      actualNamespace,
      podName,
      container,
      logStream,
      logOptions
    );

    // Read from the stream and yield each chunk
    for await (const chunk of logStream) {
      yield String(chunk);
    }
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      return;
    }
    throw error;
  }
}

/**
 * Delete a pod
 *
 * @param podName - Pod name
 * @param namespace - Namespace (or orgId)
 * @returns true if deleted, false if not found
 */
export async function deletePod(
  podName: string,
  namespace: string
): Promise<boolean> {
  const api = getCoreApi();

  // If namespace looks like an orgId, convert it
  const actualNamespace = namespace.startsWith(config.k8s.namespacePrefix)
    ? namespace
    : getOrgNamespace(namespace);

  try {
    await api.deleteNamespacedPod({
      name: podName,
      namespace: actualNamespace,
      body: {
        gracePeriodSeconds: 30,
        propagationPolicy: 'Background',
      },
    });
    return true;
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      return false;
    }
    throw error;
  }
}

/**
 * Delete all pods for a run
 * Useful for cleanup after run completion
 *
 * @param runId - Run ID
 * @param orgId - Organization ID
 * @returns Number of pods deleted
 */
export async function deleteRunPods(runId: string, orgId: string): Promise<number> {
  const api = getCoreApi();
  const namespace = getOrgNamespace(orgId);

  try {
    const response = await api.listNamespacedPod({
      namespace,
      labelSelector: `ottoagent.dev/run-id=${runId}`,
    });

    let deleted = 0;
    for (const pod of response.items) {
      if (pod.metadata?.name) {
        const wasDeleted = await deletePod(pod.metadata.name, namespace);
        if (wasDeleted) {
          deleted++;
        }
      }
    }

    return deleted;
  } catch (error) {
    const k8sError = error as { response?: { statusCode: number } };
    if (k8sError.response?.statusCode === 404) {
      return 0;
    }
    throw error;
  }
}

/**
 * Wait for pod to complete (succeeded or failed)
 * Polls pod status until it reaches a terminal state
 *
 * @param podName - Pod name
 * @param namespace - Namespace (or orgId)
 * @param timeoutMs - Timeout in milliseconds (default: 30 minutes)
 * @param pollIntervalMs - Poll interval in milliseconds (default: 5 seconds)
 * @returns Final pod info or null if pod not found
 */
export async function waitForPodCompletion(
  podName: string,
  namespace: string,
  timeoutMs = 30 * 60 * 1000,
  pollIntervalMs = 5000
): Promise<PodInfo | null> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const podInfo = await getPodStatus(podName, namespace);

    if (!podInfo) {
      return null;
    }

    // Check if pod is in a terminal state
    if (podInfo.status === 'succeeded' || podInfo.status === 'failed') {
      return podInfo;
    }

    // Wait before polling again
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  // Timeout reached
  const finalStatus = await getPodStatus(podName, namespace);
  return finalStatus;
}
