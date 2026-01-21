/**
 * Billing routes tests
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import request from 'supertest';
import express from 'express';
import { billingRouter } from './billing.js';

// Mock the dependencies
vi.mock('../middleware/requireAuth.js', () => ({
  requireAuth: (
    req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction
  ) => {
    (req as { auth?: { userId: string } }).auth = { userId: 'clerk-user-id' };
    next();
  },
}));

vi.mock('../services/userService.js');
vi.mock('../services/organizationService.js');
vi.mock('../services/billingService.js');

import { getUserByClerkId } from '../services/userService.js';
import { getMembership } from '../services/organizationService.js';
import { getBillingSummary, getPaymentMethods, getInvoices } from '../services/billingService.js';

describe('billing routes', () => {
  let app: express.Application;

  beforeEach(() => {
    vi.resetAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/orgs', billingRouter);
  });

  const mockUser = {
    id: 'user-uuid',
    email: 'test@example.com',
    name: 'Test User',
    clerkUserId: 'clerk-user-id',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockMembership = {
    id: 'membership-uuid',
    orgId: 'org-uuid',
    userId: 'user-uuid',
    role: 'admin' as const,
    createdAt: new Date(),
  };

  describe('GET /api/orgs/:orgId/billing/summary', () => {
    it('should return billing summary for valid org member', async () => {
      const mockSummary = {
        currentPeriodStart: '2026-01-01T00:00:00.000Z',
        currentPeriodEnd: '2026-01-31T23:59:59.999Z',
        nextBillingDate: '2026-02-01T00:00:00.000Z',
        totalUsage: { runs: 10, tokens: 50000, cost: 0.33 },
        hasPaymentMethod: true,
        stripeCustomerId: 'cus_test',
      };

      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getBillingSummary as Mock).mockResolvedValue(mockSummary);

      const response = await request(app).get('/api/orgs/org-uuid/billing/summary');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockSummary);
      expect(getBillingSummary).toHaveBeenCalledWith('org-uuid');
    });

    it('should return 404 if user not found', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/billing/summary');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('UserNotFound');
    });

    it('should return 403 if user is not a member', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/billing/summary');

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Forbidden');
    });

    it('should return 500 on service error', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getBillingSummary as Mock).mockRejectedValue(new Error('Service error'));

      const response = await request(app).get('/api/orgs/org-uuid/billing/summary');

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('GetBillingSummaryFailed');
    });
  });

  describe('GET /api/orgs/:orgId/billing/payment-methods', () => {
    it('should return payment methods for valid org member', async () => {
      const mockPaymentMethods = [
        {
          id: 'pm_test',
          type: 'card',
          brand: 'visa',
          last4: '4242',
          expMonth: 12,
          expYear: 2027,
          isDefault: true,
        },
      ];

      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getPaymentMethods as Mock).mockResolvedValue(mockPaymentMethods);

      const response = await request(app).get('/api/orgs/org-uuid/billing/payment-methods');

      expect(response.status).toBe(200);
      expect(response.body.paymentMethods).toEqual(mockPaymentMethods);
      expect(getPaymentMethods).toHaveBeenCalledWith('org-uuid');
    });

    it('should return empty array if no payment methods', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getPaymentMethods as Mock).mockResolvedValue([]);

      const response = await request(app).get('/api/orgs/org-uuid/billing/payment-methods');

      expect(response.status).toBe(200);
      expect(response.body.paymentMethods).toEqual([]);
    });

    it('should return 403 if user is not a member', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/billing/payment-methods');

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Forbidden');
    });
  });

  describe('GET /api/orgs/:orgId/billing/invoices', () => {
    it('should return invoices for valid org member', async () => {
      const mockInvoices = [
        {
          id: 'in_test',
          number: 'INV-0001',
          status: 'paid',
          amountDue: 5000,
          amountPaid: 5000,
          currency: 'usd',
          periodStart: '2026-01-01T00:00:00.000Z',
          periodEnd: '2026-01-31T23:59:59.999Z',
          createdAt: '2026-01-01T00:00:00.000Z',
          paidAt: '2026-01-02T00:00:00.000Z',
          hostedInvoiceUrl: 'https://stripe.com/invoice/test',
          invoicePdfUrl: 'https://stripe.com/invoice/test.pdf',
        },
      ];

      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getInvoices as Mock).mockResolvedValue(mockInvoices);

      const response = await request(app).get('/api/orgs/org-uuid/billing/invoices');

      expect(response.status).toBe(200);
      expect(response.body.invoices).toEqual(mockInvoices);
      expect(getInvoices).toHaveBeenCalledWith('org-uuid', 10);
    });

    it('should respect limit parameter', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getInvoices as Mock).mockResolvedValue([]);

      await request(app).get('/api/orgs/org-uuid/billing/invoices?limit=25');

      expect(getInvoices).toHaveBeenCalledWith('org-uuid', 25);
    });

    it('should cap limit at 100', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(mockMembership);
      (getInvoices as Mock).mockResolvedValue([]);

      await request(app).get('/api/orgs/org-uuid/billing/invoices?limit=200');

      expect(getInvoices).toHaveBeenCalledWith('org-uuid', 100);
    });

    it('should return 403 if user is not a member', async () => {
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getMembership as Mock).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/billing/invoices');

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Forbidden');
    });
  });
});
