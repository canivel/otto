/**
 * Run Log Service
 * Handles streaming and storage of run logs from Kubernetes pods
 */

import { eq, and, gte, lte, desc, asc, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { runLogs, runs, type NewRunLog, type RunLog } from '../db/schema/index.js';

/**
 * Log type for classification
 */
export type LogType = 'stdout' | 'stderr' | 'system';

/**
 * A single log entry
 */
export interface LogEntry {
  timestamp: Date;
  type: LogType;
  content: string;
}

/**
 * Parsed log line with classification
 */
export interface ParsedLogLine {
  timestamp: Date;
  type: LogType;
  content: string;
}

/**
 * Options for getting run logs
 */
export interface GetRunLogsOptions {
  limit?: number;
  offset?: number;
  sinceTimestamp?: Date;
  untilTimestamp?: Date;
  type?: LogType;
  order?: 'asc' | 'desc';
}

/**
 * Result from getRunLogs with pagination info
 */
export interface GetRunLogsResult {
  logs: RunLog[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
}

/**
 * Log buffer for batching inserts
 * Key is runId, value is array of pending log entries
 */
const logBuffer: Map<string, LogEntry[]> = new Map();

/**
 * Batch insert timers
 * Key is runId, value is setTimeout reference
 */
const flushTimers: Map<string, NodeJS.Timeout> = new Map();

/**
 * Maximum batch size before forced flush
 */
const MAX_BATCH_SIZE = 100;

/**
 * Maximum time to wait before flushing (in ms)
 */
const FLUSH_INTERVAL_MS = 1000;

/**
 * Log rotation tracking
 * Key is runId, value is the last timestamp we've seen
 */
const lastTimestamps: Map<string, Date> = new Map();

/**
 * Parse a log line to extract timestamp and classify type
 * K8s logs may include timestamps in ISO format
 *
 * @param line - Raw log line
 * @param defaultTimestamp - Timestamp to use if not parseable from line
 * @returns Parsed log line
 */
export function parseLogLine(line: string, defaultTimestamp = new Date()): ParsedLogLine {
  let timestamp = defaultTimestamp;
  let content = line;
  let type: LogType = 'stdout';

  // Try to extract ISO timestamp from start of line (K8s format)
  // Format: 2024-01-15T10:30:00.123456789Z message
  const timestampMatch = line.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+(.*)$/);
  if (timestampMatch && timestampMatch[1] && timestampMatch[2]) {
    try {
      timestamp = new Date(timestampMatch[1]);
      content = timestampMatch[2];
    } catch {
      // Keep default timestamp
    }
  }

  // Classify log type based on content patterns
  type = classifyLogType(content);

  return {
    timestamp,
    type,
    content,
  };
}

/**
 * Classify a log line as stdout, stderr, or system
 *
 * @param content - Log content
 * @returns Log type
 */
export function classifyLogType(content: string): LogType {
  const lowerContent = content.toLowerCase();

  // System messages - from K8s/container runtime and trace output
  const systemPatterns = [
    /^\[k8s\]/i,
    /^\[container\]/i,
    /^\[system\]/i,
    /^\[TRACE\]/,
    /^\[OTTO_/,
    /^={10,}/,
    /^container .* started/i,
    /^container .* exited/i,
    /^pulling image/i,
    /^pulled image/i,
    /^created container/i,
    /^started container/i,
  ];

  for (const pattern of systemPatterns) {
    if (pattern.test(content)) {
      return 'system';
    }
  }

  // Stderr patterns - errors and warnings
  const stderrPatterns = [
    /^error[:\s]/i,
    /^err[:\s]/i,
    /^fatal[:\s]/i,
    /^panic[:\s]/i,
    /^exception[:\s]/i,
    /^warn(?:ing)?[:\s]/i,
    /^failed[:\s]/i,
    /\berror\b/i,
    /\bfailed\b/i,
    /\bexception\b/i,
    /traceback/i,
    /stack trace/i,
    /^\s+at\s+/i, // Stack trace line
  ];

  for (const pattern of stderrPatterns) {
    if (pattern.test(lowerContent)) {
      return 'stderr';
    }
  }

  // Default to stdout
  return 'stdout';
}

/**
 * Append a log entry to the buffer for batched insert
 * Automatically flushes when batch size is reached or after timeout
 *
 * @param runId - Run ID
 * @param entry - Log entry to append
 */
export async function appendLog(runId: string, entry: LogEntry): Promise<void> {
  // Get or create buffer for this run
  let buffer = logBuffer.get(runId);
  if (!buffer) {
    buffer = [];
    logBuffer.set(runId, buffer);
  }

  // Add entry to buffer
  buffer.push(entry);

  // Track timestamp for log rotation
  const lastTs = lastTimestamps.get(runId);
  if (!lastTs || entry.timestamp > lastTs) {
    lastTimestamps.set(runId, entry.timestamp);
  }

  // Check if we need to flush immediately
  if (buffer.length >= MAX_BATCH_SIZE) {
    await flushLogs(runId);
    return;
  }

  // Set up delayed flush if not already scheduled
  if (!flushTimers.has(runId)) {
    const timer = setTimeout(() => {
      void flushLogs(runId);
    }, FLUSH_INTERVAL_MS);
    flushTimers.set(runId, timer);
  }
}

/**
 * Append multiple log entries at once
 *
 * @param runId - Run ID
 * @param entries - Log entries to append
 */
export async function appendLogs(runId: string, entries: LogEntry[]): Promise<void> {
  for (const entry of entries) {
    await appendLog(runId, entry);
  }
}

/**
 * Flush buffered logs to the database
 *
 * @param runId - Run ID to flush logs for
 */
export async function flushLogs(runId: string): Promise<void> {
  // Cancel any pending timer
  const timer = flushTimers.get(runId);
  if (timer) {
    clearTimeout(timer);
    flushTimers.delete(runId);
  }

  // Get and clear buffer
  const buffer = logBuffer.get(runId);
  if (!buffer || buffer.length === 0) {
    return;
  }
  logBuffer.delete(runId);

  // Convert to database records
  const records: NewRunLog[] = buffer.map((entry) => ({
    runId,
    timestamp: entry.timestamp,
    type: entry.type,
    content: entry.content,
  }));

  // Batch insert logs and update lastLogAt
  const db = getDb();
  await Promise.all([
    db.insert(runLogs).values(records),
    db.update(runs).set({ lastLogAt: new Date() }).where(eq(runs.id, runId)),
  ]);
}

/**
 * Flush all pending logs for all runs
 * Call this during shutdown to ensure no logs are lost
 */
export async function flushAllLogs(): Promise<void> {
  const runIds = Array.from(logBuffer.keys());
  await Promise.all(runIds.map((runId) => flushLogs(runId)));
}

/**
 * Get logs for a run with pagination
 *
 * @param runId - Run ID
 * @param options - Query options
 * @returns Paginated log results
 */
export async function getRunLogs(
  runId: string,
  options: GetRunLogsOptions = {}
): Promise<GetRunLogsResult> {
  const {
    limit = 100,
    offset = 0,
    sinceTimestamp,
    untilTimestamp,
    type,
    order = 'asc',
  } = options;

  const db = getDb();

  // Build conditions
  const conditions = [eq(runLogs.runId, runId)];

  if (sinceTimestamp) {
    conditions.push(gte(runLogs.timestamp, sinceTimestamp));
  }

  if (untilTimestamp) {
    conditions.push(lte(runLogs.timestamp, untilTimestamp));
  }

  if (type) {
    conditions.push(eq(runLogs.type, type));
  }

  // Get total count
  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(runLogs)
    .where(and(...conditions));

  const total = countResult[0]?.count ?? 0;

  // Get paginated logs
  const logs = await db
    .select()
    .from(runLogs)
    .where(and(...conditions))
    .orderBy(order === 'desc' ? desc(runLogs.timestamp) : asc(runLogs.timestamp))
    .limit(limit)
    .offset(offset);

  return {
    logs,
    total,
    hasMore: offset + logs.length < total,
    offset,
    limit,
  };
}

/**
 * Get the latest logs for a run (most recent N entries)
 *
 * @param runId - Run ID
 * @param count - Number of entries to return
 * @returns Log entries
 */
export async function getLatestLogs(runId: string, count = 50): Promise<RunLog[]> {
  const db = getDb();

  const logs = await db
    .select()
    .from(runLogs)
    .where(eq(runLogs.runId, runId))
    .orderBy(desc(runLogs.timestamp))
    .limit(count);

  // Return in ascending order (oldest first)
  return logs.reverse();
}

/**
 * Get logs since a specific timestamp
 * Useful for polling new logs since last fetch
 *
 * @param runId - Run ID
 * @param since - Timestamp to get logs after
 * @param limit - Maximum number of logs to return
 * @returns Log entries
 */
export async function getLogsSince(
  runId: string,
  since: Date,
  limit = 1000
): Promise<RunLog[]> {
  const db = getDb();

  return db
    .select()
    .from(runLogs)
    .where(and(eq(runLogs.runId, runId), gte(runLogs.timestamp, since)))
    .orderBy(asc(runLogs.timestamp))
    .limit(limit);
}

/**
 * Delete all logs for a run
 * Used for cleanup
 *
 * @param runId - Run ID
 * @returns Number of deleted logs
 */
export async function deleteRunLogs(runId: string): Promise<number> {
  // Cancel any pending flush
  const timer = flushTimers.get(runId);
  if (timer) {
    clearTimeout(timer);
    flushTimers.delete(runId);
  }

  // Clear buffer
  logBuffer.delete(runId);

  // Clear timestamp tracking
  lastTimestamps.delete(runId);

  // Delete from database
  const db = getDb();
  const result = await db.delete(runLogs).where(eq(runLogs.runId, runId)).returning();

  return result.length;
}

/**
 * Get the last timestamp we have logged for a run
 * Used for log rotation - to know where to continue from
 *
 * @param runId - Run ID
 * @returns Last logged timestamp or null
 */
export async function getLastLogTimestamp(runId: string): Promise<Date | null> {
  // Check in-memory first
  const inMemory = lastTimestamps.get(runId);
  if (inMemory) {
    return inMemory;
  }

  // Check database
  const db = getDb();
  const result = await db
    .select({ timestamp: runLogs.timestamp })
    .from(runLogs)
    .where(eq(runLogs.runId, runId))
    .orderBy(desc(runLogs.timestamp))
    .limit(1);

  const dbTimestamp = result[0]?.timestamp ?? null;
  if (dbTimestamp) {
    lastTimestamps.set(runId, dbTimestamp);
  }

  return dbTimestamp;
}

/**
 * Add a system log entry
 * Convenience method for adding system-level messages
 *
 * @param runId - Run ID
 * @param message - System message
 */
export async function addSystemLog(runId: string, message: string): Promise<void> {
  await appendLog(runId, {
    timestamp: new Date(),
    type: 'system',
    content: message,
  });
}

/**
 * Process a raw log chunk from K8s streaming
 * Splits into lines, parses timestamps, and classifies each line
 *
 * @param runId - Run ID
 * @param chunk - Raw log chunk
 */
export async function processLogChunk(runId: string, chunk: string): Promise<void> {
  // Split chunk into lines
  const lines = chunk.split('\n').filter((line) => line.trim() !== '');

  const entries: LogEntry[] = [];
  const now = new Date();

  for (const line of lines) {
    const parsed = parseLogLine(line, now);
    entries.push(parsed);
  }

  if (entries.length > 0) {
    await appendLogs(runId, entries);
  }
}

/**
 * Reset service state (primarily for testing)
 */
export function resetLogServiceState(): void {
  // Clear all buffers
  logBuffer.clear();

  // Clear all timers
  for (const timer of flushTimers.values()) {
    clearTimeout(timer);
  }
  flushTimers.clear();

  // Clear timestamp tracking
  lastTimestamps.clear();
}
