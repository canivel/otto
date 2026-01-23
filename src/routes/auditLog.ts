/**
 * Audit Log routes
 * Handles audit log API endpoints for compliance tracking
 */

import { Router, Request, Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { getUserByClerkId } from '../services/userService.js';
import { getMembership } from '../services/organizationService.js';
import {
  listAuditLogs,
  getDistinctActions,
  getDistinctResourceTypes,
  getAuditLogUsers,
  formatAuditLogsAsCsv,
} from '../services/auditLogService.js';

const router = Router();

/**
 * Check if user has admin/owner role
 */
function isAdminOrOwner(role: string): boolean {
  return role === 'admin' || role === 'owner';
}

/**
 * GET /api/orgs/:orgId/audit-log
 * Get audit logs for an organization (admin/owner only)
 *
 * Query parameters:
 * - startDate: ISO date string for start of period
 * - endDate: ISO date string for end of period
 * - userId: Filter by specific user
 * - action: Filter by action type
 * - resourceType: Filter by resource type
 * - limit: Number of records to return (default 50, max 100)
 * - offset: Pagination offset (default 0)
 */
async function getAuditLogsHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;
    const { orgId } = req.params;

    if (!orgId) {
      res.status(400).json({
        error: 'MissingOrgId',
        message: 'Organization ID is required',
      });
      return;
    }

    // Find the local user
    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Check if user is a member of the org
    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    // Check if user is admin or owner
    if (!isAdminOrOwner(membership.role)) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Only administrators can access audit logs',
      });
      return;
    }

    // Parse query parameters
    const startDate = req.query.startDate
      ? new Date(req.query.startDate as string)
      : undefined;
    const endDate = req.query.endDate
      ? new Date(req.query.endDate as string)
      : undefined;
    const filterUserId = req.query.userId as string | undefined;
    const filterAction = req.query.action as string | undefined;
    const filterResourceType = req.query.resourceType as string | undefined;
    const limit = req.query.limit
      ? Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10)))
      : 50;
    const offset = req.query.offset
      ? Math.max(0, parseInt(req.query.offset as string, 10))
      : 0;

    // Validate dates
    if (startDate && isNaN(startDate.getTime())) {
      res.status(400).json({
        error: 'InvalidStartDate',
        message: 'startDate must be a valid ISO date string',
      });
      return;
    }
    if (endDate && isNaN(endDate.getTime())) {
      res.status(400).json({
        error: 'InvalidEndDate',
        message: 'endDate must be a valid ISO date string',
      });
      return;
    }

    // Build options object, only including properties with values
    const options: Parameters<typeof listAuditLogs>[1] = {
      limit,
      offset,
    };
    if (startDate) {
      options.startDate = startDate;
    }
    if (endDate) {
      options.endDate = endDate;
    }
    if (filterUserId) {
      options.userId = filterUserId;
    }
    if (filterAction) {
      options.action = filterAction;
    }
    if (filterResourceType) {
      options.resourceType = filterResourceType;
    }

    // Get audit logs
    const result = await listAuditLogs(orgId, options);

    res.status(200).json({
      logs: result.logs.map((log) => ({
        id: log.id,
        userId: log.userId,
        userName: log.userName,
        userEmail: log.userEmail,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        metadata: log.metadata,
        ipAddress: log.ipAddress,
        createdAt: log.createdAt.toISOString(),
      })),
      total: result.total,
      pagination: {
        limit,
        offset,
        hasMore: offset + result.logs.length < result.total,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get audit logs';
    res.status(500).json({
      error: 'GetAuditLogsFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs/:orgId/audit-log/export
 * Export audit logs as CSV (admin/owner only)
 *
 * Query parameters: same as GET /api/orgs/:orgId/audit-log
 */
async function exportAuditLogsHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;
    const { orgId } = req.params;

    if (!orgId) {
      res.status(400).json({
        error: 'MissingOrgId',
        message: 'Organization ID is required',
      });
      return;
    }

    // Find the local user
    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Check if user is a member of the org
    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    // Check if user is admin or owner
    if (!isAdminOrOwner(membership.role)) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Only administrators can export audit logs',
      });
      return;
    }

    // Parse query parameters
    const startDate = req.query.startDate
      ? new Date(req.query.startDate as string)
      : undefined;
    const endDate = req.query.endDate
      ? new Date(req.query.endDate as string)
      : undefined;
    const filterUserId = req.query.userId as string | undefined;
    const filterAction = req.query.action as string | undefined;
    const filterResourceType = req.query.resourceType as string | undefined;

    // Export allows up to 10000 records
    const limit = 10000;

    // Validate dates
    if (startDate && isNaN(startDate.getTime())) {
      res.status(400).json({
        error: 'InvalidStartDate',
        message: 'startDate must be a valid ISO date string',
      });
      return;
    }
    if (endDate && isNaN(endDate.getTime())) {
      res.status(400).json({
        error: 'InvalidEndDate',
        message: 'endDate must be a valid ISO date string',
      });
      return;
    }

    // Build options object, only including properties with values
    const options: Parameters<typeof listAuditLogs>[1] = {
      limit,
      offset: 0,
    };
    if (startDate) {
      options.startDate = startDate;
    }
    if (endDate) {
      options.endDate = endDate;
    }
    if (filterUserId) {
      options.userId = filterUserId;
    }
    if (filterAction) {
      options.action = filterAction;
    }
    if (filterResourceType) {
      options.resourceType = filterResourceType;
    }

    // Get audit logs
    const result = await listAuditLogs(orgId, options);

    // Format as CSV
    const csv = formatAuditLogsAsCsv(result.logs);

    // Set headers for CSV download
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().split('T')[0]}.csv"`);
    res.status(200).send(csv);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to export audit logs';
    res.status(500).json({
      error: 'ExportAuditLogsFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs/:orgId/audit-log/filters
 * Get available filter options (admin/owner only)
 */
async function getFiltersHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;
    const { orgId } = req.params;

    if (!orgId) {
      res.status(400).json({
        error: 'MissingOrgId',
        message: 'Organization ID is required',
      });
      return;
    }

    // Find the local user
    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Check if user is a member of the org
    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    // Check if user is admin or owner
    if (!isAdminOrOwner(membership.role)) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Only administrators can access audit log filters',
      });
      return;
    }

    // Get filter options in parallel
    const [actions, resourceTypes, users] = await Promise.all([
      getDistinctActions(orgId),
      getDistinctResourceTypes(orgId),
      getAuditLogUsers(orgId),
    ]);

    res.status(200).json({
      actions,
      resourceTypes,
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get filters';
    res.status(500).json({
      error: 'GetFiltersFailed',
      message,
    });
  }
}

// Wire up routes with requireAuth middleware
router.get('/:orgId/audit-log', requireAuth, (req: Request, res: Response): void => {
  void getAuditLogsHandler(req, res);
});

router.get('/:orgId/audit-log/export', requireAuth, (req: Request, res: Response): void => {
  void exportAuditLogsHandler(req, res);
});

router.get('/:orgId/audit-log/filters', requireAuth, (req: Request, res: Response): void => {
  void getFiltersHandler(req, res);
});

export { router as auditLogRouter };
