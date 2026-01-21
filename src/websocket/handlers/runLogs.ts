/**
 * WebSocket handler for real-time run log streaming
 * Streams new log entries to subscribed clients within 500ms
 */

import { WebSocket } from 'ws';
import { eq, and, gt, asc } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { runLogs, runs, projects, orgMemberships, type RunLog } from '../../db/schema/index.js';

/**
 * Run log subscription message from client
 */
export interface SubscribeToRunMessage {
  type: 'subscribe';
  runId: string;
}

/**
 * Unsubscribe message from client
 */
export interface UnsubscribeFromRunMessage {
  type: 'unsubscribe';
  runId: string;
}

/**
 * Log entry broadcast message to client
 */
export interface RunLogMessage {
  type: 'run.log';
  runId: string;
  logs: RunLogEntry[];
}

/**
 * Individual log entry sent to client
 */
export interface RunLogEntry {
  id: string;
  timestamp: string;
  type: 'stdout' | 'stderr' | 'system';
  content: string;
}

/**
 * Error message sent to client
 */
export interface RunLogErrorMessage {
  type: 'error';
  error: string;
  runId?: string;
}

/**
 * Active subscription tracking
 */
interface RunSubscription {
  runId: string;
  userId: string;
  orgId: string;
  lastLogId: string | null;
  lastLogTimestamp: Date;
  pollInterval: NodeJS.Timeout;
  messageCount: number;
  lastRateLimitReset: number;
}

/**
 * Rate limiting configuration
 */
const RATE_LIMIT = {
  maxMessagesPerSecond: 10, // Max messages per second to a single client
  pollIntervalMs: 500, // Poll every 500ms for new logs (per spec)
  maxLogsPerBatch: 50, // Max logs to send in a single message
};

/**
 * Active subscriptions by WebSocket
 */
const subscriptions: Map<WebSocket, Map<string, RunSubscription>> = new Map();

/**
 * Get the org ID for a run through project lookup
 */
async function getRunOrgId(runId: string): Promise<string | null> {
  try {
    const db = getDb();
    const result = await db
      .select({ orgId: projects.orgId })
      .from(runs)
      .innerJoin(projects, eq(projects.id, runs.projectId))
      .where(eq(runs.id, runId))
      .limit(1);

    return result[0]?.orgId ?? null;
  } catch {
    return null;
  }
}

/**
 * Check if user has access to a run through org membership
 */
async function checkRunAccess(userId: string, runId: string): Promise<{ hasAccess: boolean; orgId: string | null }> {
  try {
    const db = getDb();

    // Get run with project and check org membership
    const result = await db
      .select({
        orgId: projects.orgId,
        membershipId: orgMemberships.id,
      })
      .from(runs)
      .innerJoin(projects, eq(projects.id, runs.projectId))
      .innerJoin(orgMemberships, and(
        eq(orgMemberships.orgId, projects.orgId),
        eq(orgMemberships.userId, userId)
      ))
      .where(eq(runs.id, runId))
      .limit(1);

    if (result.length > 0 && result[0]) {
      return { hasAccess: true, orgId: result[0].orgId };
    }

    // Check if run exists but user doesn't have access
    const runOrgId = await getRunOrgId(runId);
    return { hasAccess: false, orgId: runOrgId };
  } catch {
    return { hasAccess: false, orgId: null };
  }
}

/**
 * Get new logs since the last fetch
 */
async function getNewLogs(runId: string, sinceTimestamp: Date, lastLogId: string | null): Promise<RunLog[]> {
  const db = getDb();

  // Get logs after the timestamp
  const logs = await db
    .select()
    .from(runLogs)
    .where(and(
      eq(runLogs.runId, runId),
      gt(runLogs.timestamp, sinceTimestamp)
    ))
    .orderBy(asc(runLogs.timestamp))
    .limit(RATE_LIMIT.maxLogsPerBatch);

  // If we have a lastLogId, filter out duplicates that might have the same timestamp
  if (lastLogId && logs.length > 0) {
    const lastIdIndex = logs.findIndex(log => log.id === lastLogId);
    if (lastIdIndex >= 0) {
      return logs.slice(lastIdIndex + 1);
    }
  }

  return logs;
}

/**
 * Convert database log to client format
 */
function formatLogEntry(log: RunLog): RunLogEntry {
  return {
    id: log.id,
    timestamp: log.timestamp.toISOString(),
    type: log.type,
    content: log.content,
  };
}

/**
 * Send message to WebSocket if open
 */
function send(ws: WebSocket, message: RunLogMessage | RunLogErrorMessage | { type: 'subscribed' | 'unsubscribed'; runId: string }): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

/**
 * Check and apply rate limiting
 * Returns true if message can be sent, false if rate limited
 */
function checkRateLimit(subscription: RunSubscription): boolean {
  const now = Date.now();

  // Reset counter every second
  if (now - subscription.lastRateLimitReset >= 1000) {
    subscription.messageCount = 0;
    subscription.lastRateLimitReset = now;
  }

  if (subscription.messageCount >= RATE_LIMIT.maxMessagesPerSecond) {
    return false;
  }

  subscription.messageCount++;
  return true;
}

/**
 * Poll for new logs and send to client
 */
async function pollAndSendLogs(ws: WebSocket, subscription: RunSubscription): Promise<void> {
  try {
    // Check rate limit before fetching
    if (!checkRateLimit(subscription)) {
      return;
    }

    const newLogs = await getNewLogs(
      subscription.runId,
      subscription.lastLogTimestamp,
      subscription.lastLogId
    );

    if (newLogs.length > 0) {
      const lastLog = newLogs[newLogs.length - 1];
      if (lastLog) {
        subscription.lastLogTimestamp = lastLog.timestamp;
        subscription.lastLogId = lastLog.id;
      }

      send(ws, {
        type: 'run.log',
        runId: subscription.runId,
        logs: newLogs.map(formatLogEntry),
      });
    }
  } catch (error) {
    // Log error but don't stop polling
    // eslint-disable-next-line no-console
    console.error('Error polling run logs:', error);
  }
}

/**
 * Handle subscribe to run message
 */
export async function handleSubscribeToRun(
  ws: WebSocket,
  userId: string,
  message: SubscribeToRunMessage
): Promise<void> {
  const { runId } = message;

  if (!runId || typeof runId !== 'string') {
    send(ws, { type: 'error', error: 'runId is required' });
    return;
  }

  // Validate UUID format
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(runId)) {
    send(ws, { type: 'error', error: 'Invalid runId format', runId });
    return;
  }

  // Check access
  const { hasAccess, orgId } = await checkRunAccess(userId, runId);

  if (!hasAccess) {
    if (orgId === null) {
      send(ws, { type: 'error', error: 'Run not found', runId });
    } else {
      // Run exists but user is in different org
      send(ws, { type: 'error', error: 'Access denied: run belongs to a different organization', runId });
    }
    return;
  }

  // Check if already subscribed
  let clientSubs = subscriptions.get(ws);
  if (!clientSubs) {
    clientSubs = new Map();
    subscriptions.set(ws, clientSubs);
  }

  if (clientSubs.has(runId)) {
    send(ws, { type: 'subscribed', runId });
    return;
  }

  // Create subscription
  const subscription: RunSubscription = {
    runId,
    userId,
    orgId: orgId!,
    lastLogId: null,
    lastLogTimestamp: new Date(0), // Start from beginning
    messageCount: 0,
    lastRateLimitReset: Date.now(),
    pollInterval: setInterval(() => {
      void pollAndSendLogs(ws, subscription);
    }, RATE_LIMIT.pollIntervalMs),
  };

  clientSubs.set(runId, subscription);

  send(ws, { type: 'subscribed', runId });

  // Immediately poll for existing logs
  void pollAndSendLogs(ws, subscription);
}

/**
 * Handle unsubscribe from run message
 */
export function handleUnsubscribeFromRun(
  ws: WebSocket,
  message: UnsubscribeFromRunMessage
): void {
  const { runId } = message;

  if (!runId || typeof runId !== 'string') {
    send(ws, { type: 'error', error: 'runId is required' });
    return;
  }

  const clientSubs = subscriptions.get(ws);
  const subscription = clientSubs?.get(runId);

  if (subscription) {
    clearInterval(subscription.pollInterval);
    clientSubs!.delete(runId);

    if (clientSubs!.size === 0) {
      subscriptions.delete(ws);
    }
  }

  send(ws, { type: 'unsubscribed', runId });
}

/**
 * Clean up all subscriptions for a client
 * Call this when a client disconnects
 */
export function cleanupClientSubscriptions(ws: WebSocket): void {
  const clientSubs = subscriptions.get(ws);
  if (clientSubs) {
    for (const subscription of clientSubs.values()) {
      clearInterval(subscription.pollInterval);
    }
    subscriptions.delete(ws);
  }
}

/**
 * Get active subscription count for a run
 * Useful for monitoring
 */
export function getRunSubscriptionCount(runId: string): number {
  let count = 0;
  for (const clientSubs of subscriptions.values()) {
    if (clientSubs.has(runId)) {
      count++;
    }
  }
  return count;
}

/**
 * Get total active subscription count
 * Useful for monitoring
 */
export function getTotalSubscriptionCount(): number {
  let count = 0;
  for (const clientSubs of subscriptions.values()) {
    count += clientSubs.size;
  }
  return count;
}

/**
 * Reset all subscriptions (for testing)
 */
export function resetSubscriptions(): void {
  for (const clientSubs of subscriptions.values()) {
    for (const subscription of clientSubs.values()) {
      clearInterval(subscription.pollInterval);
    }
  }
  subscriptions.clear();
}
