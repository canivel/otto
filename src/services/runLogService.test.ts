/**
 * Tests for runLogService
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  parseLogLine,
  classifyLogType,
  appendLog,
  flushLogs,
  getRunLogs,
  getLatestLogs,
  deleteRunLogs,
  getLastLogTimestamp,
  addSystemLog,
  processLogChunk,
  resetLogServiceState,
  type LogEntry,
} from './runLogService.js';
import { getDb } from '../db/index.js';
import { runLogs } from '../db/schema/index.js';

// Mock the database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(),
}));

describe('runLogService', () => {
  const mockInsert = vi.fn().mockReturnValue({
    values: vi.fn().mockResolvedValue(undefined),
  });

  const mockSelect = vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            offset: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    }),
  });

  const mockDelete = vi.fn().mockReturnValue({
    where: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([]),
    }),
  });

  const mockDb = {
    insert: mockInsert,
    select: mockSelect,
    delete: mockDelete,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetLogServiceState();
    (getDb as ReturnType<typeof vi.fn>).mockReturnValue(mockDb);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetLogServiceState();
  });

  describe('parseLogLine', () => {
    it('should parse log line without timestamp', () => {
      const defaultTs = new Date('2026-01-15T10:00:00Z');
      const result = parseLogLine('Hello world', defaultTs);

      expect(result.content).toBe('Hello world');
      expect(result.timestamp).toEqual(defaultTs);
      expect(result.type).toBe('stdout');
    });

    it('should extract ISO timestamp from K8s log format', () => {
      const line = '2026-01-15T10:30:00.123456Z Starting application';
      const result = parseLogLine(line);

      expect(result.content).toBe('Starting application');
      expect(result.timestamp.toISOString()).toContain('2026-01-15');
      expect(result.type).toBe('stdout');
    });

    it('should classify error messages as stderr', () => {
      const result = parseLogLine('Error: Connection failed');
      expect(result.type).toBe('stderr');
    });

    it('should classify warning messages as stderr', () => {
      const result = parseLogLine('Warning: deprecated API');
      expect(result.type).toBe('stderr');
    });

    it('should classify stack trace lines as stderr', () => {
      const result = parseLogLine('    at Function.processModule (/app/index.js:42)');
      expect(result.type).toBe('stderr');
    });

    it('should classify system messages', () => {
      const result = parseLogLine('[k8s] Container started');
      expect(result.type).toBe('system');
    });
  });

  describe('classifyLogType', () => {
    it('should classify error messages as stderr', () => {
      expect(classifyLogType('Error: something went wrong')).toBe('stderr');
      expect(classifyLogType('fatal: unable to connect')).toBe('stderr');
      expect(classifyLogType('panic: runtime error')).toBe('stderr');
    });

    it('should classify warning messages as stderr', () => {
      expect(classifyLogType('Warning: deprecated')).toBe('stderr');
      expect(classifyLogType('WARN: memory usage high')).toBe('stderr');
    });

    it('should classify system messages', () => {
      expect(classifyLogType('[k8s] Pod starting')).toBe('system');
      expect(classifyLogType('[container] Started')).toBe('system');
      expect(classifyLogType('Pulling image nginx:latest')).toBe('system');
    });

    it('should default to stdout', () => {
      expect(classifyLogType('Application started')).toBe('stdout');
      expect(classifyLogType('Processing request')).toBe('stdout');
    });
  });

  describe('appendLog', () => {
    it('should buffer log entries', async () => {
      const runId = 'test-run-1';
      const entry: LogEntry = {
        timestamp: new Date(),
        type: 'stdout',
        content: 'Test log message',
      };

      await appendLog(runId, entry);

      // Should not have inserted yet (buffered)
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('should flush after timeout', async () => {
      const runId = 'test-run-2';
      const entry: LogEntry = {
        timestamp: new Date(),
        type: 'stdout',
        content: 'Test log message',
      };

      await appendLog(runId, entry);
      expect(mockInsert).not.toHaveBeenCalled();

      // Fast-forward past flush interval
      await vi.advanceTimersByTimeAsync(1100);

      expect(mockInsert).toHaveBeenCalled();
    });

    it('should flush when batch size is reached', async () => {
      const runId = 'test-run-3';

      // Add 100 entries (MAX_BATCH_SIZE)
      for (let i = 0; i < 100; i++) {
        await appendLog(runId, {
          timestamp: new Date(),
          type: 'stdout',
          content: `Log message ${i}`,
        });
      }

      // Should have flushed
      expect(mockInsert).toHaveBeenCalled();
    });
  });

  describe('flushLogs', () => {
    it('should insert buffered logs to database', async () => {
      const runId = 'test-run-4';

      await appendLog(runId, {
        timestamp: new Date(),
        type: 'stdout',
        content: 'Message 1',
      });
      await appendLog(runId, {
        timestamp: new Date(),
        type: 'stderr',
        content: 'Error message',
      });

      await flushLogs(runId);

      expect(mockInsert).toHaveBeenCalledWith(runLogs);
      const insertResult = mockInsert.mock.results[0] as { value: { values: ReturnType<typeof vi.fn> } } | undefined;
      expect(insertResult).toBeDefined();
      if (insertResult) {
        const insertCall = insertResult.value.values;
        expect(insertCall).toHaveBeenCalled();
      }
    });

    it('should do nothing if buffer is empty', async () => {
      await flushLogs('non-existent-run');
      expect(mockInsert).not.toHaveBeenCalled();
    });
  });

  describe('getRunLogs', () => {
    it('should query logs with pagination', async () => {
      const mockLogs = [
        { id: '1', runId: 'run-1', timestamp: new Date(), type: 'stdout', content: 'Log 1' },
        { id: '2', runId: 'run-1', timestamp: new Date(), type: 'stdout', content: 'Log 2' },
      ];

      const mockSelectChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                offset: vi.fn().mockResolvedValue(mockLogs),
              }),
            }),
          }),
        }),
      };

      const mockCountChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 2 }]),
        }),
      };

      mockDb.select = vi.fn()
        .mockReturnValueOnce(mockCountChain)
        .mockReturnValueOnce(mockSelectChain);

      const result = await getRunLogs('run-1', { limit: 10, offset: 0 });

      expect(result.logs).toEqual(mockLogs);
      expect(result.total).toBe(2);
      expect(result.hasMore).toBe(false);
    });

    it('should filter by log type', async () => {
      const mockSelectChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                offset: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      };

      const mockCountChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 0 }]),
        }),
      };

      mockDb.select = vi.fn()
        .mockReturnValueOnce(mockCountChain)
        .mockReturnValueOnce(mockSelectChain);

      await getRunLogs('run-1', { type: 'stderr' });

      // Verify select was called
      expect(mockDb.select).toHaveBeenCalled();
    });
  });

  describe('getLatestLogs', () => {
    it('should get logs in descending order then reverse', async () => {
      const mockLogs = [
        { id: '2', runId: 'run-1', timestamp: new Date('2026-01-15T10:01:00Z'), type: 'stdout' as const, content: 'Log 2' },
        { id: '1', runId: 'run-1', timestamp: new Date('2026-01-15T10:00:00Z'), type: 'stdout' as const, content: 'Log 1' },
      ];

      const mockSelectChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(mockLogs),
            }),
          }),
        }),
      };

      mockDb.select = vi.fn().mockReturnValue(mockSelectChain);

      const result = await getLatestLogs('run-1', 50);

      // Should be reversed (oldest first)
      expect(result.length).toBe(2);
      expect(result[0]?.content).toBe('Log 1');
      expect(result[1]?.content).toBe('Log 2');
    });
  });

  describe('deleteRunLogs', () => {
    it('should delete logs from database', async () => {
      mockDb.delete = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: '1' }, { id: '2' }]),
        }),
      });

      const result = await deleteRunLogs('run-to-delete');

      expect(result).toBe(2);
      expect(mockDb.delete).toHaveBeenCalledWith(runLogs);
    });

    it('should clear pending buffer', async () => {
      const runId = 'run-to-delete-2';

      // Add to buffer
      await appendLog(runId, {
        timestamp: new Date(),
        type: 'stdout',
        content: 'Test',
      });

      mockDb.delete = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      await deleteRunLogs(runId);

      // Flush should not insert anything (buffer was cleared)
      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });
      await flushLogs(runId);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });
  });

  describe('getLastLogTimestamp', () => {
    it('should return timestamp from database if not in memory', async () => {
      const dbTimestamp = new Date('2026-01-15T10:30:00Z');

      const mockSelectChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ timestamp: dbTimestamp }]),
            }),
          }),
        }),
      };

      mockDb.select = vi.fn().mockReturnValue(mockSelectChain);

      const result = await getLastLogTimestamp('run-with-logs');

      expect(result).toEqual(dbTimestamp);
    });

    it('should return null if no logs exist', async () => {
      const mockSelectChain = {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };

      mockDb.select = vi.fn().mockReturnValue(mockSelectChain);

      const result = await getLastLogTimestamp('run-without-logs');

      expect(result).toBeNull();
    });
  });

  describe('addSystemLog', () => {
    it('should add a system log entry', async () => {
      // Set up fresh mock for this test
      const localMockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });
      mockDb.insert = localMockInsert;

      await addSystemLog('run-1', 'Test system message');

      // Trigger flush
      await flushLogs('run-1');

      expect(localMockInsert).toHaveBeenCalled();
    });
  });

  describe('processLogChunk', () => {
    it('should split chunk into lines and process each', async () => {
      const chunk = 'Line 1\nLine 2\nError: something failed\n';

      await processLogChunk('run-1', chunk);

      // Flush to verify entries were added
      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockImplementation((records: { content: string; type: string }[]) => {
          expect(records).toHaveLength(3);
          expect(records[0]?.content).toBe('Line 1');
          expect(records[1]?.content).toBe('Line 2');
          expect(records[2]?.content).toBe('Error: something failed');
          expect(records[2]?.type).toBe('stderr');
          return Promise.resolve();
        }),
      });

      await flushLogs('run-1');
    });

    it('should skip empty lines', async () => {
      const chunk = 'Line 1\n\n\nLine 2\n';

      await processLogChunk('run-1', chunk);

      mockDb.insert = vi.fn().mockReturnValue({
        values: vi.fn().mockImplementation((records: unknown[]) => {
          expect(records).toHaveLength(2);
          return Promise.resolve();
        }),
      });

      await flushLogs('run-1');
    });
  });
});
