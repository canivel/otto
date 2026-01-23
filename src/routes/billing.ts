/**
 * Billing routes
 * Handles billing data API endpoints for payment methods, invoices, and billing summary
 */

import { Router, Request, Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { getUserByClerkId } from '../services/userService.js';
import { getMembership } from '../services/organizationService.js';
import { getBillingSummary, getPaymentMethods, getInvoices } from '../services/billingService.js';

const router = Router();

/**
 * GET /api/orgs/:orgId/billing/summary
 * Get billing summary for an organization including next billing date and period
 */
async function getBillingSummaryHandler(req: Request, res: Response): Promise<void> {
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

    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    const summary = await getBillingSummary(orgId);
    res.status(200).json(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get billing summary';
    res.status(500).json({
      error: 'GetBillingSummaryFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs/:orgId/billing/payment-methods
 * Get payment methods on file for an organization
 */
async function getPaymentMethodsHandler(req: Request, res: Response): Promise<void> {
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

    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    const paymentMethods = await getPaymentMethods(orgId);
    res.status(200).json({ paymentMethods });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get payment methods';
    res.status(500).json({
      error: 'GetPaymentMethodsFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs/:orgId/billing/invoices
 * Get invoices for an organization
 *
 * Query parameters:
 * - limit: Number of invoices to return (default 10)
 */
async function getInvoicesHandler(req: Request, res: Response): Promise<void> {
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

    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    const limit = req.query.limit
      ? Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10)))
      : 10;

    const invoices = await getInvoices(orgId, limit);
    res.status(200).json({ invoices });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get invoices';
    res.status(500).json({
      error: 'GetInvoicesFailed',
      message,
    });
  }
}

// Wire up routes with requireAuth middleware
router.get('/:orgId/billing/summary', requireAuth, (req: Request, res: Response): void => {
  void getBillingSummaryHandler(req, res);
});

router.get('/:orgId/billing/payment-methods', requireAuth, (req: Request, res: Response): void => {
  void getPaymentMethodsHandler(req, res);
});

router.get('/:orgId/billing/invoices', requireAuth, (req: Request, res: Response): void => {
  void getInvoicesHandler(req, res);
});

export { router as billingRouter };
