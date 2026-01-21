/**
 * Billing service tests
 */

/* eslint-disable @typescript-eslint/no-non-null-assertion */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import Stripe from 'stripe';

// Mock dependencies before importing the module
vi.mock('../db/index.js', () => ({
  getDb: vi.fn().mockReturnValue({
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnValue([{ stripeCustomerId: 'cus_test' }]),
  }),
}));

vi.mock('./stripeService.js', () => ({
  getStripeClient: vi.fn().mockReturnValue({
    paymentMethods: {
      list: vi.fn(),
    },
    customers: {
      retrieve: vi.fn(),
    },
    invoices: {
      list: vi.fn(),
    },
  }),
  StripeServiceError: class extends Error {
    constructor(message: string, public stripeError?: Stripe.errors.StripeError) {
      super(message);
      this.name = 'StripeServiceError';
    }
  },
}));

vi.mock('./usageService.js', () => ({
  getUsageAggregation: vi.fn().mockResolvedValue({
    totalTokens: 50000,
    totalCost: 0.33,
    recordCount: 10,
  }),
}));

import { getDb } from '../db/index.js';
import { getStripeClient } from './stripeService.js';
import { getUsageAggregation } from './usageService.js';
import { getPaymentMethods, getInvoices, getBillingSummary } from './billingService.js';

describe('billingService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getPaymentMethods', () => {
    it('should return empty array when org has no Stripe customer', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: null }]),
      });

      const result = await getPaymentMethods('org-uuid');

      expect(result).toEqual([]);
    });

    it('should return payment methods with default status', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: 'cus_test' }]),
      });

      const mockStripe = getStripeClient();
      (mockStripe.paymentMethods.list as Mock).mockResolvedValue({
        data: [
          {
            id: 'pm_test',
            type: 'card',
            card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2027 },
          },
        ],
      });
      (mockStripe.customers.retrieve as Mock).mockResolvedValue({
        id: 'cus_test',
        deleted: false,
        invoice_settings: { default_payment_method: 'pm_test' },
      });

      const result = await getPaymentMethods('org-uuid');

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: 'pm_test',
        type: 'card',
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2027,
        isDefault: true,
      });
    });

    it('should handle non-default payment methods', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: 'cus_test' }]),
      });

      const mockStripe = getStripeClient();
      (mockStripe.paymentMethods.list as Mock).mockResolvedValue({
        data: [
          {
            id: 'pm_test',
            type: 'card',
            card: { brand: 'mastercard', last4: '5555', exp_month: 6, exp_year: 2026 },
          },
        ],
      });
      (mockStripe.customers.retrieve as Mock).mockResolvedValue({
        id: 'cus_test',
        deleted: false,
        invoice_settings: { default_payment_method: 'pm_other' },
      });

      const result = await getPaymentMethods('org-uuid');

      expect(result[0]!.isDefault).toBe(false);
    });
  });

  describe('getInvoices', () => {
    it('should return empty array when org has no Stripe customer', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: null }]),
      });

      const result = await getInvoices('org-uuid');

      expect(result).toEqual([]);
    });

    it('should return invoices with proper formatting', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: 'cus_test' }]),
      });

      const mockStripe = getStripeClient();
      (mockStripe.invoices.list as Mock).mockResolvedValue({
        data: [
          {
            id: 'in_test',
            number: 'INV-0001',
            status: 'paid',
            amount_due: 5000,
            amount_paid: 5000,
            currency: 'usd',
            period_start: 1704067200, // 2024-01-01
            period_end: 1706745599, // 2024-01-31
            created: 1704067200,
            status_transitions: { paid_at: 1704153600 },
            hosted_invoice_url: 'https://stripe.com/invoice/test',
            invoice_pdf: 'https://stripe.com/invoice/test.pdf',
          },
        ],
      });

      const result = await getInvoices('org-uuid', 10);

      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('in_test');
      expect(result[0]!.number).toBe('INV-0001');
      expect(result[0]!.status).toBe('paid');
      expect(result[0]!.amountDue).toBe(5000);
      expect(result[0]!.hostedInvoiceUrl).toBe('https://stripe.com/invoice/test');
    });
  });

  describe('getBillingSummary', () => {
    it('should return billing summary with usage data', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: 'cus_test' }]),
      });

      const mockStripe = getStripeClient();
      (mockStripe.paymentMethods.list as Mock).mockResolvedValue({
        data: [{ id: 'pm_test' }],
      });

      const result = await getBillingSummary('org-uuid');

      expect(result.totalUsage.runs).toBe(10);
      expect(result.totalUsage.tokens).toBe(50000);
      expect(result.totalUsage.cost).toBe(0.33);
      expect(result.hasPaymentMethod).toBe(true);
      expect(result.stripeCustomerId).toBe('cus_test');
      expect(result.currentPeriodStart).toBeDefined();
      expect(result.currentPeriodEnd).toBeDefined();
      expect(result.nextBillingDate).toBeDefined();
    });

    it('should indicate no payment method when none exists', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: 'cus_test' }]),
      });

      const mockStripe = getStripeClient();
      (mockStripe.paymentMethods.list as Mock).mockResolvedValue({
        data: [],
      });

      const result = await getBillingSummary('org-uuid');

      expect(result.hasPaymentMethod).toBe(false);
    });

    it('should handle missing Stripe customer', async () => {
      (getDb as Mock).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([{ stripeCustomerId: null }]),
      });

      const result = await getBillingSummary('org-uuid');

      expect(result.hasPaymentMethod).toBe(false);
      expect(result.stripeCustomerId).toBe(null);
      expect(getUsageAggregation).toHaveBeenCalled();
    });
  });
});
