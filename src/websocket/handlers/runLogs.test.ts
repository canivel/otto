/**
 * Tests for run log WebSocket handler
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WebSocket } from 'ws';

// Mock the database module
vi.mock('../../db/index.js', () => ({
  getDb: vi.fn(),
}));

import { getDb } from '../../db/index.js';
import {
  handleSubscribeToRun,
  handleUnsubscribeFromRun,
  cleanupClientSubscriptions,
  getRunSubscriptionCount,
  getTotalSubscriptionCount,
  resetSubscriptions,
  type SubscribeToRunMessage,
  type UnsubscribeFromRunMessage,
  type RunLogMessage,
  type RunLogErrorMessage,
  type RunLogEntry,
} from './runLogs.js';

// Test fixtures
const TEST_USER_ID = 'user-123';
const TEST_RUN_ID = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const TEST_ORG_ID = 'org-456';
const TEST_OTHER_ORG_ID = 'org-789';

// Response types for type-safe parsing
interface SubscribedResponse {
  type: 'subscribed';
  runId: string;
}

interface UnsubscribedResponse {
  type: 'unsubscribed';
  runId: string;
}

type ParsedResponse = RunLogMessage | RunLogErrorMessage | SubscribedResponse | UnsubscribedResponse;

function parseResponse(msg: string): ParsedResponse {
  return JSON.parse(msg) as ParsedResponse;
}

describe('runLogs handler', () => {
  let mockWs: WebSocket;
  let sentMessages: string[];
  let mockDb: ReturnType<typeof createMockDb>;

  function createMockDb() {
    const limitMock = vi.fn();
    const mockSelectChain = {
      from: vi.fn().mockReturnThis() as ReturnType<typeof vi.fn>,
      innerJoin: vi.fn().mockReturnThis() as ReturnType<typeof vi.fn>,
      where: vi.fn().mockReturnThis() as ReturnType<typeof vi.fn>,
      orderBy: vi.fn().mockReturnThis() as ReturnType<typeof vi.fn>,
      limit: limitMock,
    };

    return {
      select: vi.fn(() => mockSelectChain),
      mockSelectChain,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetSubscriptions();

    // Create mock WebSocket
    sentMessages = [];
    mockWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn((msg: string) => sentMessages.push(msg)),
    } as unknown as WebSocket;

    // Create mock database
    mockDb = createMockDb();
    vi.mocked(getDb).mockReturnValue(mockDb as unknown as ReturnType<typeof getDb>);
  });

  afterEach(() => {
    resetSubscriptions();
    vi.useRealTimers();
  });

  describe('handleSubscribeToRun', () => {
    it('should return error for missing runId', async () => {
      const message = { type: 'subscribe' } as SubscribeToRunMessage;

      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!);
      expect(response.type).toBe('error');
      expect((response as RunLogErrorMessage).error).toBe('runId is required');
    });

    it('should return error for invalid runId format', async () => {
      const message: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: 'invalid-uuid',
      };

      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!);
      expect(response.type).toBe('error');
      expect((response as RunLogErrorMessage).error).toBe('Invalid runId format');
    });

    it('should return error for non-existent run', async () => {
      mockDb.mockSelectChain.limit.mockResolvedValue([]);

      const message: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      };

      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!);
      expect(response.type).toBe('error');
      expect((response as RunLogErrorMessage).error).toBe('Run not found');
    });

    it('should return error when run belongs to different organization', async () => {
      // First call: access check returns no membership (user not in org)
      // Second call: run exists check returns the org ID
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([]) // No membership found
        .mockResolvedValueOnce([{ orgId: TEST_OTHER_ORG_ID }]); // Run exists in another org

      const message: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      };

      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!) as RunLogErrorMessage;
      expect(response.type).toBe('error');
      expect(response.error).toBe('Access denied: run belongs to a different organization');
      expect(response.runId).toBe(TEST_RUN_ID);
    });

    it('should successfully subscribe to run with access', async () => {
      // Access check returns membership
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }])
        .mockResolvedValue([]); // No initial logs

      const message: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      };

      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      // Should send subscribed message
      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!) as SubscribedResponse;
      expect(response.type).toBe('subscribed');
      expect(response.runId).toBe(TEST_RUN_ID);

      // Should have active subscription
      expect(getRunSubscriptionCount(TEST_RUN_ID)).toBe(1);
      expect(getTotalSubscriptionCount()).toBe(1);
    });

    it('should handle already subscribed gracefully', async () => {
      // Access check returns membership for both subscriptions
      // First subscription: access check + initial poll
      // Second subscription: just returns subscribed immediately
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // First access check
        .mockResolvedValueOnce([]) // First initial poll
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]); // Second access check (not called since already subscribed)

      const message: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      };

      // Subscribe first time
      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);
      expect(getRunSubscriptionCount(TEST_RUN_ID)).toBe(1);

      // Clear messages and subscribe again
      sentMessages = [];
      await handleSubscribeToRun(mockWs, TEST_USER_ID, message);

      // Should still respond with subscribed
      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!);
      expect(response.type).toBe('subscribed');

      // Should only have one subscription
      expect(getRunSubscriptionCount(TEST_RUN_ID)).toBe(1);
    });
  });

  describe('handleUnsubscribeFromRun', () => {
    it('should return error for missing runId', () => {
      const message = { type: 'unsubscribe' } as UnsubscribeFromRunMessage;

      handleUnsubscribeFromRun(mockWs, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!);
      expect(response.type).toBe('error');
      expect((response as RunLogErrorMessage).error).toBe('runId is required');
    });

    it('should handle unsubscribe from non-existent subscription gracefully', () => {
      const message: UnsubscribeFromRunMessage = {
        type: 'unsubscribe',
        runId: TEST_RUN_ID,
      };

      handleUnsubscribeFromRun(mockWs, message);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!) as UnsubscribedResponse;
      expect(response.type).toBe('unsubscribed');
      expect(response.runId).toBe(TEST_RUN_ID);
    });

    it('should successfully unsubscribe from active subscription', async () => {
      // First subscribe
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }])
        .mockResolvedValue([]);

      const subscribeMsg: SubscribeToRunMessage = {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      };

      await handleSubscribeToRun(mockWs, TEST_USER_ID, subscribeMsg);
      expect(getRunSubscriptionCount(TEST_RUN_ID)).toBe(1);

      // Clear messages and unsubscribe
      sentMessages = [];
      const unsubscribeMsg: UnsubscribeFromRunMessage = {
        type: 'unsubscribe',
        runId: TEST_RUN_ID,
      };

      handleUnsubscribeFromRun(mockWs, unsubscribeMsg);

      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!) as UnsubscribedResponse;
      expect(response.type).toBe('unsubscribed');
      expect(response.runId).toBe(TEST_RUN_ID);

      // Subscription should be removed
      expect(getRunSubscriptionCount(TEST_RUN_ID)).toBe(0);
      expect(getTotalSubscriptionCount()).toBe(0);
    });
  });

  describe('cleanupClientSubscriptions', () => {
    it('should clean up all subscriptions for a client', async () => {
      // Subscribe to two runs
      const runId1 = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
      const runId2 = 'a47bc20c-68dd-5483-b678-1f13c3d4e580';

      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // first run access check
        .mockResolvedValueOnce([]) // first run initial poll
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // second run access check
        .mockResolvedValue([]); // subsequent polls return empty

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: runId1,
      });

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: runId2,
      });

      expect(getTotalSubscriptionCount()).toBe(2);

      // Cleanup
      cleanupClientSubscriptions(mockWs);

      expect(getTotalSubscriptionCount()).toBe(0);
      expect(getRunSubscriptionCount(runId1)).toBe(0);
      expect(getRunSubscriptionCount(runId2)).toBe(0);
    });

    it('should handle cleanup for client with no subscriptions', () => {
      expect(() => cleanupClientSubscriptions(mockWs)).not.toThrow();
      expect(getTotalSubscriptionCount()).toBe(0);
    });
  });

  describe('log streaming with polling', () => {
    it('should poll for new logs and send to client', async () => {
      const testLog = {
        id: 'log-1',
        runId: TEST_RUN_ID,
        timestamp: new Date('2024-01-15T10:00:00Z'),
        type: 'stdout' as const,
        content: 'Test log message',
      };

      // Setup subscription
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }])
        .mockResolvedValueOnce([]) // Initial poll - no logs
        .mockResolvedValueOnce([testLog]); // Second poll - one log

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      });

      // Clear subscription message
      sentMessages = [];

      // Advance time to trigger poll
      await vi.advanceTimersByTimeAsync(500);

      // Should have received log message
      expect(sentMessages.length).toBe(1);
      const response = parseResponse(sentMessages[0]!) as RunLogMessage;
      expect(response.type).toBe('run.log');
      expect(response.runId).toBe(TEST_RUN_ID);
      expect(response.logs).toHaveLength(1);
      expect(response.logs[0]).toEqual({
        id: 'log-1',
        timestamp: '2024-01-15T10:00:00.000Z',
        type: 'stdout',
        content: 'Test log message',
      });
    });

    it('should include log type and timestamp in messages', async () => {
      const testLogs = [
        {
          id: 'log-1',
          runId: TEST_RUN_ID,
          timestamp: new Date('2024-01-15T10:00:00Z'),
          type: 'stdout' as const,
          content: 'stdout message',
        },
        {
          id: 'log-2',
          runId: TEST_RUN_ID,
          timestamp: new Date('2024-01-15T10:00:01Z'),
          type: 'stderr' as const,
          content: 'error message',
        },
        {
          id: 'log-3',
          runId: TEST_RUN_ID,
          timestamp: new Date('2024-01-15T10:00:02Z'),
          type: 'system' as const,
          content: 'system message',
        },
      ];

      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // access check
        .mockResolvedValueOnce(testLogs) // initial poll returns logs
        .mockResolvedValue([]); // subsequent polls return empty

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      });

      // Wait for async poll to complete (the initial poll is called with void)
      await vi.advanceTimersByTimeAsync(10);

      // Find the run.log message (skip subscribed message)
      const logMessages = sentMessages
        .map(m => parseResponse(m))
        .filter((m): m is RunLogMessage => m.type === 'run.log');

      expect(logMessages.length).toBe(1);
      const logMsg = logMessages[0]!;
      expect(logMsg.logs).toHaveLength(3);

      // Verify each log has type and timestamp
      const log0 = logMsg.logs[0] as RunLogEntry;
      const log1 = logMsg.logs[1] as RunLogEntry;
      const log2 = logMsg.logs[2] as RunLogEntry;
      expect(log0).toMatchObject({
        type: 'stdout',
        timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      });
      expect(log1).toMatchObject({
        type: 'stderr',
        timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      });
      expect(log2).toMatchObject({
        type: 'system',
        timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      });
    });
  });

  describe('rate limiting', () => {
    it('should respect rate limit of messages per second', async () => {
      // Return different log IDs each time to simulate new logs
      let logCounter = 0;
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // access check
        .mockResolvedValueOnce([]) // initial poll - empty
        .mockImplementation(() => {
          logCounter++;
          return Promise.resolve([{
            id: `log-${logCounter}`,
            runId: TEST_RUN_ID,
            timestamp: new Date(Date.now() + logCounter * 1000),
            type: 'stdout' as const,
            content: `Log message ${logCounter}`,
          }]);
        });

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      });

      // Clear subscription message
      sentMessages = [];

      // Trigger 12 polls quickly (within 1 second)
      for (let i = 0; i < 12; i++) {
        await vi.advanceTimersByTimeAsync(80); // 80ms * 12 = 960ms < 1s
      }

      // Should be rate limited to max 10 messages per second
      const logMessages = sentMessages.filter(m => parseResponse(m).type === 'run.log');
      expect(logMessages.length).toBeLessThanOrEqual(10);
    });

    it('should reset rate limit after 1 second', async () => {
      // Return different log IDs each time to simulate new logs
      let logCounter = 0;
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }])
        .mockResolvedValueOnce([]) // initial poll - empty
        .mockImplementation(() => {
          logCounter++;
          return Promise.resolve([{
            id: `log-${logCounter}`,
            runId: TEST_RUN_ID,
            timestamp: new Date(Date.now() + logCounter * 1000),
            type: 'stdout' as const,
            content: `Test ${logCounter}`,
          }]);
        });

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: TEST_RUN_ID,
      });

      sentMessages = [];

      // Hit rate limit (10 messages in first second)
      for (let i = 0; i < 15; i++) {
        await vi.advanceTimersByTimeAsync(80);
      }

      const firstSecondMessages = sentMessages.filter(m => parseResponse(m).type === 'run.log');
      expect(firstSecondMessages.length).toBeLessThanOrEqual(10);

      // Advance past 1 second to reset rate limit
      sentMessages = [];
      await vi.advanceTimersByTimeAsync(1100); // > 1 second to ensure reset

      // Should be able to send more messages after reset
      expect(sentMessages.filter(m => parseResponse(m).type === 'run.log').length).toBeGreaterThan(0);
    });
  });

  describe('monitoring functions', () => {
    it('should track subscription counts correctly', async () => {
      mockDb.mockSelectChain.limit
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // first run access check
        .mockResolvedValueOnce([]) // first run initial poll
        .mockResolvedValueOnce([{ orgId: TEST_ORG_ID, membershipId: 'mem-1' }]) // second run access check
        .mockResolvedValue([]); // subsequent polls return empty

      const runId1 = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
      const runId2 = 'a47bc20c-68dd-5483-b678-1f13c3d4e580';

      expect(getTotalSubscriptionCount()).toBe(0);
      expect(getRunSubscriptionCount(runId1)).toBe(0);

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: runId1,
      });

      expect(getTotalSubscriptionCount()).toBe(1);
      expect(getRunSubscriptionCount(runId1)).toBe(1);
      expect(getRunSubscriptionCount(runId2)).toBe(0);

      await handleSubscribeToRun(mockWs, TEST_USER_ID, {
        type: 'subscribe',
        runId: runId2,
      });

      expect(getTotalSubscriptionCount()).toBe(2);
      expect(getRunSubscriptionCount(runId1)).toBe(1);
      expect(getRunSubscriptionCount(runId2)).toBe(1);
    });
  });
});
