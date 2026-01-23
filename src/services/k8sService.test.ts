/**
 * Tests for Kubernetes service
 */

/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Create mock objects at module level
const mockCoreApiMethods = {
  readNamespace: vi.fn(),
  createNamespace: vi.fn(),
  createNamespacedPod: vi.fn(),
  readNamespacedPod: vi.fn(),
  readNamespacedPodLog: vi.fn(),
  deleteNamespacedPod: vi.fn(),
  listNamespacedPod: vi.fn(),
};

// Mock @kubernetes/client-node
vi.mock('@kubernetes/client-node', () => {
  const mockKubeConfig = {
    loadFromFile: vi.fn(),
    loadFromCluster: vi.fn(),
    loadFromDefault: vi.fn(),
    makeApiClient: vi.fn(() => mockCoreApiMethods),
  };

  return {
    KubeConfig: vi.fn(() => mockKubeConfig),
    CoreV1Api: vi.fn(() => mockCoreApiMethods),
    Log: vi.fn(),
  };
});

// Import after mocking
import {
  initKubeClient,
  getCoreApi,
  resetK8sClient,
  getOrgNamespace,
  ensureOrgNamespace,
  generatePodName,
  createRunPod,
  getPodStatus,
  getPodLogs,
  deletePod,
  deleteRunPods,
  waitForPodCompletion,
  type CreateRunPodOptions,
} from './k8sService.js';

describe('k8sService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetK8sClient();
  });

  afterEach(() => {
    resetK8sClient();
  });

  describe('initKubeClient', () => {
    it('should return a singleton KubeConfig instance', () => {
      const kc1 = initKubeClient();
      const kc2 = initKubeClient();
      expect(kc1).toBe(kc2);
    });
  });

  describe('getCoreApi', () => {
    it('should return a CoreV1Api instance', () => {
      const api = getCoreApi();
      expect(api).toBeDefined();
    });

    it('should return a singleton CoreV1Api instance', () => {
      const api1 = getCoreApi();
      const api2 = getCoreApi();
      expect(api1).toBe(api2);
    });
  });

  describe('getOrgNamespace', () => {
    it('should generate namespace name with prefix', () => {
      const namespace = getOrgNamespace('org-123');
      expect(namespace).toBe('otto-org-org-123');
    });

    it('should sanitize invalid characters', () => {
      const namespace = getOrgNamespace('Org_Test!@#');
      expect(namespace).toBe('otto-org-org-test---');
    });

    it('should truncate long org IDs', () => {
      const longOrgId = 'a'.repeat(100);
      const namespace = getOrgNamespace(longOrgId);
      // Prefix is 9 chars, max org ID portion is 40 chars
      expect(namespace.length).toBeLessThanOrEqual(49);
    });
  });

  describe('generatePodName', () => {
    it('should generate pod name with run prefix', () => {
      const podName = generatePodName('run-123');
      expect(podName).toBe('run-run-123');
    });

    it('should sanitize invalid characters', () => {
      const podName = generatePodName('RUN_Test!@#');
      expect(podName).toBe('run-run-test---');
    });

    it('should truncate long run IDs', () => {
      const longRunId = 'a'.repeat(100);
      const podName = generatePodName(longRunId);
      // 'run-' prefix (4 chars) + max 50 chars from runId
      expect(podName.length).toBeLessThanOrEqual(54);
    });
  });

  describe('ensureOrgNamespace', () => {
    it('should not create namespace if it already exists', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockResolvedValue({});

      const namespace = await ensureOrgNamespace('org-123');

      expect(namespace).toBe('otto-org-org-123');
      expect(mockCoreApiMethods.readNamespace).toHaveBeenCalledWith({ name: 'otto-org-org-123' });
      expect(mockCoreApiMethods.createNamespace).not.toHaveBeenCalled();
    });

    it('should create namespace if it does not exist', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });
      mockCoreApiMethods.createNamespace = vi.fn().mockResolvedValue({});

      const namespace = await ensureOrgNamespace('org-123');

      expect(namespace).toBe('otto-org-org-123');
      expect(mockCoreApiMethods.createNamespace).toHaveBeenCalledWith({
        body: {
          metadata: {
            name: 'otto-org-org-123',
            labels: {
              'ottoagent.dev/org-id': 'org-123',
              'ottoagent.dev/managed-by': 'otto-agent',
            },
          },
        },
      });
    });

    it('should throw on non-404 errors', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockRejectedValue({
        response: { statusCode: 500 },
      });

      await expect(ensureOrgNamespace('org-123')).rejects.toEqual({
        response: { statusCode: 500 },
      });
    });
  });

  describe('createRunPod', () => {
    const validOptions: CreateRunPodOptions = {
      runId: 'run-123',
      orgId: 'org-456',
      projectId: 'proj-789',
      storyId: 'story-abc',
      agent: 'claude',
      repoUrl: 'https://github.com/test/repo',
      branch: 'main',
      prompt: 'Test prompt',
    };

    it('should create a pod with correct configuration', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockResolvedValue({});
      mockCoreApiMethods.createNamespacedPod = vi.fn().mockResolvedValue({});

      const podName = await createRunPod(validOptions);

      expect(podName).toBe('run-run-123');
      expect(mockCoreApiMethods.createNamespacedPod).toHaveBeenCalledWith({
        namespace: 'otto-org-org-456',
        body: expect.objectContaining({
          metadata: expect.objectContaining({
            name: 'run-run-123',
            namespace: 'otto-org-org-456',
            labels: expect.objectContaining({
              'ottoagent.dev/run-id': 'run-123',
              'ottoagent.dev/project-id': 'proj-789',
              'ottoagent.dev/org-id': 'org-456',
            }),
          }),
          spec: expect.objectContaining({
            restartPolicy: 'Never',
            containers: expect.arrayContaining([
              expect.objectContaining({
                name: 'agent-runner',
                env: expect.arrayContaining([
                  { name: 'RUN_ID', value: 'run-123' },
                  { name: 'PROJECT_ID', value: 'proj-789' },
                  { name: 'STORY_ID', value: 'story-abc' },
                  { name: 'AGENT', value: 'claude' },
                ]),
              }),
            ]),
          }),
        }),
      });
    });

    it('should handle null storyId', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockResolvedValue({});
      mockCoreApiMethods.createNamespacedPod = vi.fn().mockResolvedValue({});

      const options = { ...validOptions, storyId: null };
      await createRunPod(options);

      expect(mockCoreApiMethods.createNamespacedPod).toHaveBeenCalledWith({
        namespace: expect.any(String),
        body: expect.objectContaining({
          spec: expect.objectContaining({
            containers: expect.arrayContaining([
              expect.objectContaining({
                env: expect.arrayContaining([
                  { name: 'STORY_ID', value: '' },
                ]),
              }),
            ]),
          }),
        }),
      });
    });

    it('should include custom env vars', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockResolvedValue({});
      mockCoreApiMethods.createNamespacedPod = vi.fn().mockResolvedValue({});

      const options = {
        ...validOptions,
        envVars: { CUSTOM_VAR: 'custom-value' },
      };
      await createRunPod(options);

      expect(mockCoreApiMethods.createNamespacedPod).toHaveBeenCalledWith({
        namespace: expect.any(String),
        body: expect.objectContaining({
          spec: expect.objectContaining({
            containers: expect.arrayContaining([
              expect.objectContaining({
                env: expect.arrayContaining([
                  { name: 'CUSTOM_VAR', value: 'custom-value' },
                ]),
              }),
            ]),
          }),
        }),
      });
    });

    it('should throw with clear error message on failure', async () => {
      mockCoreApiMethods.readNamespace = vi.fn().mockResolvedValue({});
      mockCoreApiMethods.createNamespacedPod = vi.fn().mockRejectedValue({
        response: { body: { message: 'Pod quota exceeded' } },
      });

      await expect(createRunPod(validOptions)).rejects.toThrow(
        'Failed to create pod: Pod quota exceeded'
      );
    });
  });

  describe('getPodStatus', () => {
    it('should return pod info for running pod', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockResolvedValue({
        metadata: { name: 'test-pod' },
        status: {
          phase: 'Running',
          startTime: '2024-01-01T00:00:00Z',
          containerStatuses: [
            {
              name: 'agent-runner',
              ready: true,
              state: { running: { startedAt: '2024-01-01T00:00:00Z' } },
            },
          ],
        },
      });

      const status = await getPodStatus('test-pod', 'otto-org-org-123');

      expect(status).toEqual({
        name: 'test-pod',
        namespace: 'otto-org-org-123',
        status: 'running',
        phase: 'Running',
        startTime: expect.any(Date),
        containerStatuses: [
          {
            name: 'agent-runner',
            ready: true,
            state: 'running',
            reason: undefined,
            exitCode: undefined,
          },
        ],
      });
    });

    it('should return pod info for succeeded pod', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockResolvedValue({
        metadata: { name: 'test-pod' },
        status: {
          phase: 'Succeeded',
          containerStatuses: [
            {
              name: 'agent-runner',
              ready: false,
              state: { terminated: { exitCode: 0, reason: 'Completed' } },
            },
          ],
        },
      });

      const status = await getPodStatus('test-pod', 'otto-org-org-123');

      expect(status?.status).toBe('succeeded');
      expect(status?.containerStatuses?.[0]?.state).toBe('terminated');
      expect(status?.containerStatuses?.[0]?.exitCode).toBe(0);
    });

    it('should return null for non-existent pod', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });

      const status = await getPodStatus('nonexistent', 'otto-org-org-123');

      expect(status).toBeNull();
    });

    it('should convert orgId to namespace if not prefixed', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockResolvedValue({
        metadata: { name: 'test-pod' },
        status: { phase: 'Running' },
      });

      await getPodStatus('test-pod', 'org-123');

      expect(mockCoreApiMethods.readNamespacedPod).toHaveBeenCalledWith({
        name: 'test-pod',
        namespace: 'otto-org-org-123',
      });
    });
  });

  describe('getPodLogs', () => {
    it('should return logs as a readable stream', async () => {
      mockCoreApiMethods.readNamespacedPodLog = vi.fn().mockResolvedValue('Log line 1\nLog line 2\n');

      const stream = await getPodLogs('test-pod', 'otto-org-org-123');

      expect(stream).toBeDefined();
      const chunks: string[] = [];
      for await (const chunk of stream!) {
        chunks.push(chunk.toString());
      }
      expect(chunks.join('')).toBe('Log line 1\nLog line 2\n');
    });

    it('should return null for non-existent pod', async () => {
      mockCoreApiMethods.readNamespacedPodLog = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });

      const stream = await getPodLogs('nonexistent', 'otto-org-org-123');

      expect(stream).toBeNull();
    });

    it('should use default container name', async () => {
      mockCoreApiMethods.readNamespacedPodLog = vi.fn().mockResolvedValue('');

      await getPodLogs('test-pod', 'otto-org-org-123');

      expect(mockCoreApiMethods.readNamespacedPodLog).toHaveBeenCalledWith({
        name: 'test-pod',
        namespace: 'otto-org-org-123',
        container: 'agent-runner',
        follow: false,
        tailLines: undefined,
        sinceSeconds: undefined,
      });
    });

    it('should pass through options', async () => {
      mockCoreApiMethods.readNamespacedPodLog = vi.fn().mockResolvedValue('');

      await getPodLogs('test-pod', 'otto-org-org-123', {
        tailLines: 100,
        sinceSeconds: 60,
        container: 'custom-container',
      });

      expect(mockCoreApiMethods.readNamespacedPodLog).toHaveBeenCalledWith({
        name: 'test-pod',
        namespace: 'otto-org-org-123',
        container: 'custom-container',
        follow: false,
        tailLines: 100,
        sinceSeconds: 60,
      });
    });
  });

  describe('deletePod', () => {
    it('should delete pod and return true', async () => {
      mockCoreApiMethods.deleteNamespacedPod = vi.fn().mockResolvedValue({});

      const result = await deletePod('test-pod', 'otto-org-org-123');

      expect(result).toBe(true);
      expect(mockCoreApiMethods.deleteNamespacedPod).toHaveBeenCalledWith({
        name: 'test-pod',
        namespace: 'otto-org-org-123',
        body: {
          gracePeriodSeconds: 30,
          propagationPolicy: 'Background',
        },
      });
    });

    it('should return false for non-existent pod', async () => {
      mockCoreApiMethods.deleteNamespacedPod = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });

      const result = await deletePod('nonexistent', 'otto-org-org-123');

      expect(result).toBe(false);
    });

    it('should throw on other errors', async () => {
      mockCoreApiMethods.deleteNamespacedPod = vi.fn().mockRejectedValue({
        response: { statusCode: 500 },
      });

      await expect(deletePod('test-pod', 'otto-org-org-123')).rejects.toEqual({
        response: { statusCode: 500 },
      });
    });
  });

  describe('deleteRunPods', () => {
    it('should delete all pods matching runId', async () => {
      mockCoreApiMethods.listNamespacedPod = vi.fn().mockResolvedValue({
        items: [
          { metadata: { name: 'run-123-1' } },
          { metadata: { name: 'run-123-2' } },
        ],
      });
      mockCoreApiMethods.deleteNamespacedPod = vi.fn().mockResolvedValue({});

      const count = await deleteRunPods('run-123', 'org-456');

      expect(count).toBe(2);
      expect(mockCoreApiMethods.listNamespacedPod).toHaveBeenCalledWith({
        namespace: 'otto-org-org-456',
        labelSelector: 'ottoagent.dev/run-id=run-123',
      });
    });

    it('should return 0 when namespace does not exist', async () => {
      mockCoreApiMethods.listNamespacedPod = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });

      const count = await deleteRunPods('run-123', 'org-456');

      expect(count).toBe(0);
    });
  });

  describe('waitForPodCompletion', () => {
    it('should return immediately when pod is already completed', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockResolvedValue({
        metadata: { name: 'test-pod' },
        status: { phase: 'Succeeded' },
      });

      const result = await waitForPodCompletion('test-pod', 'otto-org-org-123', 5000, 100);

      expect(result?.status).toBe('succeeded');
      expect(mockCoreApiMethods.readNamespacedPod).toHaveBeenCalledTimes(1);
    });

    it('should poll until pod completes', async () => {
      let callCount = 0;
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount < 3) {
          return Promise.resolve({
            metadata: { name: 'test-pod' },
            status: { phase: 'Running' },
          });
        }
        return Promise.resolve({
          metadata: { name: 'test-pod' },
          status: { phase: 'Succeeded' },
        });
      });

      const result = await waitForPodCompletion('test-pod', 'otto-org-org-123', 5000, 50);

      expect(result?.status).toBe('succeeded');
      expect(callCount).toBe(3);
    });

    it('should return null when pod is deleted', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockRejectedValue({
        response: { statusCode: 404 },
      });

      const result = await waitForPodCompletion('test-pod', 'otto-org-org-123', 5000, 100);

      expect(result).toBeNull();
    });

    it('should return pod info on failed pod', async () => {
      mockCoreApiMethods.readNamespacedPod = vi.fn().mockResolvedValue({
        metadata: { name: 'test-pod' },
        status: {
          phase: 'Failed',
          containerStatuses: [
            {
              name: 'agent-runner',
              ready: false,
              state: { terminated: { exitCode: 1, reason: 'Error' } },
            },
          ],
        },
      });

      const result = await waitForPodCompletion('test-pod', 'otto-org-org-123', 5000, 100);

      expect(result?.status).toBe('failed');
    });
  });
});
