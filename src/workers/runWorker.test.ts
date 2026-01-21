/**
 * Tests for run worker
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq Worker
const mockWorkerOn = vi.fn();
const mockWorkerClose = vi.fn();

vi.mock('bullmq', () => ({
  Worker: vi.fn().mockImplementation(() => ({
    on: mockWorkerOn,
    close: mockWorkerClose,
  })),
}));

// Mock the queue
vi.mock('../queues/runQueue.js', () => ({
  getConnectionOptions: vi.fn().mockReturnValue({
    url: 'redis://localhost:6379',
    maxRetriesPerRequest: null,
  }),
  RUN_QUEUE_NAME: 'run-queue',
}));

// Mock config
vi.mock('../config/index.js', () => ({
  config: {
    redisUrl: 'redis://localhost:6379',
  },
}));

// Mock the database
const mockDbUpdate = vi.fn();
const mockDbSet = vi.fn();
const mockDbWhere = vi.fn();

vi.mock('../db/index.js', () => ({
  getDb: vi.fn().mockReturnValue({
    update: (table: any) => {
      mockDbUpdate(table);
      return {
        set: (data: any) => {
          mockDbSet(data);
          return {
            where: mockDbWhere,
          };
        },
      };
    },
  }),
}));

import {
  createRunWorker,
  getRunWorker,
  stopRunWorker,
  resetWorkerState,
  isTransientFailure,
  updateRunStatus,
} from './runWorker.js';

describe('Run Worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetWorkerState();
  });

  afterEach(async () => {
    await stopRunWorker();
    resetWorkerState();
  });

  describe('createRunWorker', () => {
    it('should create a worker instance', () => {
      const worker = createRunWorker();
      expect(worker).toBeDefined();
    });

    it('should return the same worker on subsequent calls', () => {
      const worker1 = createRunWorker();
      const worker2 = createRunWorker();
      expect(worker1).toBe(worker2);
    });

    it('should accept custom concurrency', () => {
      const worker = createRunWorker(10);
      expect(worker).toBeDefined();
    });

    it('should set up event handlers', () => {
      createRunWorker();
      // Check that event handlers were set up
      expect(mockWorkerOn).toHaveBeenCalledWith('completed', expect.any(Function));
      expect(mockWorkerOn).toHaveBeenCalledWith('failed', expect.any(Function));
      expect(mockWorkerOn).toHaveBeenCalledWith('error', expect.any(Function));
      expect(mockWorkerOn).toHaveBeenCalledWith('stalled', expect.any(Function));
    });
  });

  describe('getRunWorker', () => {
    it('should return null when worker not created', () => {
      expect(getRunWorker()).toBeNull();
    });

    it('should return worker when created', () => {
      createRunWorker();
      expect(getRunWorker()).toBeDefined();
    });
  });

  describe('stopRunWorker', () => {
    it('should close the worker when it exists', async () => {
      createRunWorker();
      await stopRunWorker();
      expect(mockWorkerClose).toHaveBeenCalled();
      expect(getRunWorker()).toBeNull();
    });

    it('should do nothing when worker does not exist', async () => {
      await stopRunWorker();
      expect(mockWorkerClose).not.toHaveBeenCalled();
    });
  });

  describe('isTransientFailure', () => {
    it('should return false for non-Error objects', () => {
      expect(isTransientFailure('string error')).toBe(false);
      expect(isTransientFailure(null)).toBe(false);
      expect(isTransientFailure(undefined)).toBe(false);
      expect(isTransientFailure(123)).toBe(false);
    });

    it('should return true for connection errors', () => {
      expect(isTransientFailure(new Error('ECONNREFUSED'))).toBe(true);
      expect(isTransientFailure(new Error('ECONNRESET'))).toBe(true);
      expect(isTransientFailure(new Error('Connection refused'))).toBe(false);
    });

    it('should return true for timeout errors', () => {
      expect(isTransientFailure(new Error('ETIMEDOUT'))).toBe(true);
      expect(isTransientFailure(new Error('Request timeout'))).toBe(true);
    });

    it('should return true for network errors', () => {
      expect(isTransientFailure(new Error('Network error'))).toBe(true);
      expect(isTransientFailure(new Error('socket hang up'))).toBe(true);
    });

    it('should return true for DNS errors', () => {
      expect(isTransientFailure(new Error('ENOTFOUND'))).toBe(true);
    });

    it('should return true for rate limit errors', () => {
      expect(isTransientFailure(new Error('rate limit exceeded'))).toBe(true);
    });

    it('should return true for HTTP 5xx errors', () => {
      expect(isTransientFailure(new Error('HTTP 502'))).toBe(true);
      expect(isTransientFailure(new Error('HTTP 503'))).toBe(true);
      expect(isTransientFailure(new Error('HTTP 504'))).toBe(true);
    });

    it('should return false for permanent errors', () => {
      expect(isTransientFailure(new Error('Invalid request'))).toBe(false);
      expect(isTransientFailure(new Error('Not found'))).toBe(false);
      expect(isTransientFailure(new Error('Authentication failed'))).toBe(false);
    });
  });

  describe('updateRunStatus', () => {
    it('should update run status in database', async () => {
      mockDbWhere.mockResolvedValue(undefined);

      await updateRunStatus('run-123', 'running');

      expect(mockDbUpdate).toHaveBeenCalled();
      expect(mockDbSet).toHaveBeenCalledWith({ status: 'running' });
      expect(mockDbWhere).toHaveBeenCalled();
    });

    it('should include additional fields when provided', async () => {
      mockDbWhere.mockResolvedValue(undefined);

      const startedAt = new Date();
      await updateRunStatus('run-123', 'running', { startedAt });

      expect(mockDbSet).toHaveBeenCalledWith({
        status: 'running',
        startedAt,
      });
    });

    it('should handle all additional fields', async () => {
      mockDbWhere.mockResolvedValue(undefined);

      const completedAt = new Date();
      await updateRunStatus('run-123', 'failed', {
        completedAt,
        durationMs: 5000,
        errorMessage: 'Test error',
        tokensUsed: 100,
        commitSha: 'abc123',
      });

      expect(mockDbSet).toHaveBeenCalledWith({
        status: 'failed',
        completedAt,
        durationMs: 5000,
        errorMessage: 'Test error',
        tokensUsed: 100,
        commitSha: 'abc123',
      });
    });
  });
});
