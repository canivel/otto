/**
 * Tests for run queue
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock bullmq
const mockQueueAdd = vi.fn();
const mockQueueGetJob = vi.fn();
const mockQueueClose = vi.fn();
const mockQueueEventsClose = vi.fn();

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(() => ({
    add: mockQueueAdd,
    getJob: mockQueueGetJob,
    close: mockQueueClose,
  })),
  QueueEvents: vi.fn().mockImplementation(() => ({
    close: mockQueueEventsClose,
  })),
}));

// Mock config
vi.mock('../config/index.js', () => ({
  config: {
    redisUrl: 'redis://localhost:6379',
  },
}));

import {
  getConnectionOptions,
  getRunQueue,
  getQueueEvents,
  enqueueRunJob,
  getJobProgress,
  getJobState,
  closeQueueConnections,
  resetQueueState,
  RUN_QUEUE_NAME,
  DEFAULT_JOB_OPTIONS,
  type RunJobData,
} from './runQueue.js';

describe('Run Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetQueueState();
  });

  afterEach(() => {
    resetQueueState();
  });

  describe('RUN_QUEUE_NAME', () => {
    it('should be defined', () => {
      expect(RUN_QUEUE_NAME).toBe('run-queue');
    });
  });

  describe('DEFAULT_JOB_OPTIONS', () => {
    it('should have retry configuration', () => {
      expect(DEFAULT_JOB_OPTIONS.attempts).toBe(3);
      expect(DEFAULT_JOB_OPTIONS.backoff.type).toBe('exponential');
      expect(DEFAULT_JOB_OPTIONS.backoff.delay).toBe(5000);
    });

    it('should have job cleanup configuration', () => {
      expect(DEFAULT_JOB_OPTIONS.removeOnComplete.age).toBe(24 * 3600);
      expect(DEFAULT_JOB_OPTIONS.removeOnComplete.count).toBe(1000);
      expect(DEFAULT_JOB_OPTIONS.removeOnFail.age).toBe(7 * 24 * 3600);
    });
  });

  describe('getConnectionOptions', () => {
    it('should return connection options with URL and required BullMQ settings', () => {
      const options = getConnectionOptions();
      expect(options.url).toBe('redis://localhost:6379');
      expect(options.maxRetriesPerRequest).toBeNull();
    });
  });

  describe('getRunQueue', () => {
    it('should create a Queue instance', () => {
      const queue = getRunQueue();
      expect(queue).toBeDefined();
    });

    it('should return the same queue on subsequent calls', () => {
      const queue1 = getRunQueue();
      const queue2 = getRunQueue();
      expect(queue1).toBe(queue2);
    });
  });

  describe('getQueueEvents', () => {
    it('should create a QueueEvents instance', () => {
      const events = getQueueEvents();
      expect(events).toBeDefined();
    });

    it('should return the same instance on subsequent calls', () => {
      const events1 = getQueueEvents();
      const events2 = getQueueEvents();
      expect(events1).toBe(events2);
    });
  });

  describe('enqueueRunJob', () => {
    it('should add a job to the queue', async () => {
      const jobData: RunJobData = {
        runId: 'run-123',
        projectId: 'project-456',
        storyId: 'story-789',
        agent: 'claude',
      };

      mockQueueAdd.mockResolvedValue({ id: 'run-123' });

      const jobId = await enqueueRunJob(jobData);

      expect(mockQueueAdd).toHaveBeenCalledWith(
        'run-run-123',
        jobData,
        { jobId: 'run-123' }
      );
      expect(jobId).toBe('run-123');
    });

    it('should handle null storyId', async () => {
      const jobData: RunJobData = {
        runId: 'run-123',
        projectId: 'project-456',
        storyId: null,
        agent: 'openai',
      };

      mockQueueAdd.mockResolvedValue({ id: 'run-123' });

      const jobId = await enqueueRunJob(jobData);

      expect(mockQueueAdd).toHaveBeenCalledWith(
        'run-run-123',
        jobData,
        { jobId: 'run-123' }
      );
      expect(jobId).toBe('run-123');
    });

    it('should return runId if job id is not available', async () => {
      const jobData: RunJobData = {
        runId: 'run-123',
        projectId: 'project-456',
        storyId: null,
        agent: 'claude',
      };

      mockQueueAdd.mockResolvedValue({ id: undefined });

      const jobId = await enqueueRunJob(jobData);

      expect(jobId).toBe('run-123');
    });
  });

  describe('getJobProgress', () => {
    it('should return job progress when job exists', async () => {
      mockQueueGetJob.mockResolvedValue({ progress: 50 });

      const progress = await getJobProgress('run-123');

      expect(progress).toBe(50);
      expect(mockQueueGetJob).toHaveBeenCalledWith('run-123');
    });

    it('should return null when job not found', async () => {
      mockQueueGetJob.mockResolvedValue(null);

      const progress = await getJobProgress('non-existent');

      expect(progress).toBeNull();
    });

    it('should return 0 when progress is not a number', async () => {
      mockQueueGetJob.mockResolvedValue({ progress: 'unknown' });

      const progress = await getJobProgress('run-123');

      expect(progress).toBe(0);
    });
  });

  describe('getJobState', () => {
    it('should return job state when job exists', async () => {
      mockQueueGetJob.mockResolvedValue({
        getState: vi.fn().mockResolvedValue('active'),
      });

      const state = await getJobState('run-123');

      expect(state).toBe('active');
    });

    it('should return null when job not found', async () => {
      mockQueueGetJob.mockResolvedValue(null);

      const state = await getJobState('non-existent');

      expect(state).toBeNull();
    });
  });

  describe('closeQueueConnections', () => {
    it('should close all connections', async () => {
      // Initialize connections
      getRunQueue();
      getQueueEvents();

      await closeQueueConnections();

      expect(mockQueueEventsClose).toHaveBeenCalled();
      expect(mockQueueClose).toHaveBeenCalled();
    });

    it('should handle closing when nothing is initialized', async () => {
      // Should not throw
      await closeQueueConnections();
    });
  });
});
