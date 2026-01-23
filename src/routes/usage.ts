/**
 * Usage routes
 * Handles usage tracking and reporting API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { getUserByClerkId } from '../services/userService.js';
import { getMembership } from '../services/organizationService.js';
import { listUsageRecords } from '../services/usageService.js';

const router = Router();

/**
 * GET /api/orgs/:orgId/usage
 * Get usage records and aggregation for an organization
 *
 * Query parameters:
 * - startDate: ISO date string for start of period
 * - endDate: ISO date string for end of period
 * - limit: Number of records to return (default 50)
 * - offset: Pagination offset (default 0)
 */
async function getUsageHandler(req: Request, res: Response): Promise<void> {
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

    // Parse query parameters
    const startDate = req.query.startDate
      ? new Date(req.query.startDate as string)
      : undefined;
    const endDate = req.query.endDate
      ? new Date(req.query.endDate as string)
      : undefined;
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

    // Build options object, only including dates if valid
    const options: Parameters<typeof listUsageRecords>[1] = {
      limit,
      offset,
    };
    if (startDate) {
      options.startDate = startDate;
    }
    if (endDate) {
      options.endDate = endDate;
    }

    // Get usage records
    const usageResponse = await listUsageRecords(orgId, options);

    res.status(200).json({
      records: usageResponse.records.map((record) => ({
        id: record.id,
        runId: record.runId,
        tokensUsed: record.tokensUsed,
        cost: record.cost,
        recordedAt: record.recordedAt.toISOString(),
      })),
      total: usageResponse.total,
      aggregation: {
        totalTokens: usageResponse.aggregation.totalTokens,
        totalCost: usageResponse.aggregation.totalCost,
        recordCount: usageResponse.aggregation.recordCount,
      },
      pagination: {
        limit,
        offset,
        hasMore: offset + usageResponse.records.length < usageResponse.total,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get usage';
    res.status(500).json({
      error: 'GetUsageFailed',
      message,
    });
  }
}

// Wire up routes with requireAuth middleware
router.get('/:orgId/usage', requireAuth, (req: Request, res: Response): void => {
  void getUsageHandler(req, res);
});

export { router as usageRouter };
