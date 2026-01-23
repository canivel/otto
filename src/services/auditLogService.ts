/**
 * Audit Log service
 * Handles audit log retrieval and filtering for compliance
 */

import { eq, and, gte, lte, sql, desc, inArray } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { auditLogs, users } from '../db/schema/index.js';

/**
 * Options for listing audit logs
 */
export interface ListAuditLogsOptions {
  startDate?: Date;
  endDate?: Date;
  userId?: string;
  action?: string;
  resourceType?: string;
  limit?: number;
  offset?: number;
}

/**
 * Audit log with user details
 */
export interface AuditLogWithUser {
  id: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  createdAt: Date;
}

/**
 * List audit logs response
 */
export interface ListAuditLogsResponse {
  logs: AuditLogWithUser[];
  total: number;
}

/**
 * Get distinct action types in an organization's audit log
 *
 * @param orgId - Organization ID
 * @returns Array of unique action strings
 */
export async function getDistinctActions(orgId: string): Promise<string[]> {
  const db = getDb();

  const result = await db
    .selectDistinct({ action: auditLogs.action })
    .from(auditLogs)
    .where(eq(auditLogs.orgId, orgId))
    .orderBy(auditLogs.action);

  return result.map((r) => r.action);
}

/**
 * Get distinct resource types in an organization's audit log
 *
 * @param orgId - Organization ID
 * @returns Array of unique resource type strings
 */
export async function getDistinctResourceTypes(orgId: string): Promise<string[]> {
  const db = getDb();

  const result = await db
    .selectDistinct({ resourceType: auditLogs.resourceType })
    .from(auditLogs)
    .where(eq(auditLogs.orgId, orgId))
    .orderBy(auditLogs.resourceType);

  return result.map((r) => r.resourceType);
}

/**
 * Get users who have audit log entries in an organization
 *
 * @param orgId - Organization ID
 * @returns Array of user objects with id, name, and email
 */
export async function getAuditLogUsers(
  orgId: string
): Promise<Array<{ id: string; name: string | null; email: string }>> {
  const db = getDb();

  // Get distinct user IDs from audit logs
  const userIdResult = await db
    .selectDistinct({ userId: auditLogs.userId })
    .from(auditLogs)
    .where(and(eq(auditLogs.orgId, orgId), sql`${auditLogs.userId} IS NOT NULL`));

  const userIds = userIdResult
    .filter((r) => r.userId !== null)
    .map((r) => r.userId as string);

  if (userIds.length === 0) {
    return [];
  }

  // Get user details
  const userResult = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
    })
    .from(users)
    .where(inArray(users.id, userIds))
    .orderBy(users.name);

  return userResult;
}

/**
 * List audit logs for an organization with filtering
 *
 * @param orgId - Organization ID
 * @param options - Filtering and pagination options
 * @returns List of audit logs with user details
 */
export async function listAuditLogs(
  orgId: string,
  options: ListAuditLogsOptions = {}
): Promise<ListAuditLogsResponse> {
  const db = getDb();
  const { startDate, endDate, userId, action, resourceType, limit = 50, offset = 0 } = options;

  // Build conditions
  const conditions = [eq(auditLogs.orgId, orgId)];

  if (startDate) {
    conditions.push(gte(auditLogs.createdAt, startDate));
  }
  if (endDate) {
    conditions.push(lte(auditLogs.createdAt, endDate));
  }
  if (userId) {
    conditions.push(eq(auditLogs.userId, userId));
  }
  if (action) {
    conditions.push(eq(auditLogs.action, action));
  }
  if (resourceType) {
    conditions.push(eq(auditLogs.resourceType, resourceType));
  }

  // Get logs with user details using left join
  const logs = await db
    .select({
      id: auditLogs.id,
      userId: auditLogs.userId,
      userName: users.name,
      userEmail: users.email,
      action: auditLogs.action,
      resourceType: auditLogs.resourceType,
      resourceId: auditLogs.resourceId,
      metadata: auditLogs.metadata,
      ipAddress: auditLogs.ipAddress,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(and(...conditions))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(auditLogs)
    .where(and(...conditions));

  const total = countResult[0]?.count ?? 0;

  return {
    logs: logs.map((log) => ({
      id: log.id,
      userId: log.userId,
      userName: log.userName,
      userEmail: log.userEmail,
      action: log.action,
      resourceType: log.resourceType,
      resourceId: log.resourceId,
      metadata: log.metadata,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt,
    })),
    total,
  };
}

/**
 * Format audit logs as CSV
 *
 * @param logs - Array of audit logs with user details
 * @returns CSV string
 */
export function formatAuditLogsAsCsv(logs: AuditLogWithUser[]): string {
  const headers = ['Timestamp', 'User', 'Email', 'Action', 'Resource Type', 'Resource ID', 'IP Address', 'Metadata'];
  const rows = logs.map((log) => [
    log.createdAt.toISOString(),
    log.userName ?? 'System',
    log.userEmail ?? '',
    log.action,
    log.resourceType,
    log.resourceId ?? '',
    log.ipAddress ?? '',
    log.metadata ? JSON.stringify(log.metadata) : '',
  ]);

  // Escape CSV values
  const escapeValue = (value: string): string => {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  };

  const csvLines = [
    headers.join(','),
    ...rows.map((row) => row.map(escapeValue).join(',')),
  ];

  return csvLines.join('\n');
}
