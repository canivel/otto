/**
 * Tests for Stripe service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import Stripe from 'stripe';

// Mock the config
vi.mock('../config/index.js', () => ({
  config: {
    stripe: {
      secretKey: 'sk_test_mock',
      webhookSecret: 'whsec_mock',
    },
  },
}));

// Mock the database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([{ stripeCustomerId: null }])),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve()),
      })),
    })),
  })),
}));

// Mock Stripe
vi.mock('stripe', () => {
  const mockCustomers = {
    create: vi.fn(),
    retrieve: vi.fn(),
  };

  const mockCheckout = {
    sessions: {
      create: vi.fn(),
    },
  };

  const mockBilling = {
    meterEvents: {
      create: vi.fn(),
    },
  };

  const mockWebhooks = {
    constructEvent: vi.fn(),
  };

  const MockStripe = vi.fn(() => ({
    customers: mockCustomers,
    checkout: mockCheckout,
    billing: mockBilling,
    webhooks: mockWebhooks,
  }));

  // Attach errors namespace
  (MockStripe as any).errors = {
    StripeError: class StripeError extends Error {
      type: string = 'StripeError';
      code: string | undefined = undefined;
      constructor(message: string, code?: string) {
        super(message);
        this.code = code;
      }
    },
    StripeSignatureVerificationError: class StripeSignatureVerificationError extends Error {
      type: string = 'StripeSignatureVerificationError';
    },
  };

  return { default: MockStripe };
});

import {
  getStripeClient,
  createCustomer,
  createCheckoutSession,
  createUsageRecord,
  verifyWebhookSignature,
  getCustomer,
  StripeServiceError,
} from './stripeService.js';

describe('stripeService', () => {
  let mockStripeInstance: any;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset the stripe client singleton by clearing the module state
    // Get a fresh instance for each test
    mockStripeInstance = getStripeClient();
  });

  describe('getStripeClient', () => {
    it('should return a Stripe instance', () => {
      const client = getStripeClient();
      expect(client).toBeDefined();
    });

    it('should return the same instance on multiple calls', () => {
      const client1 = getStripeClient();
      const client2 = getStripeClient();
      expect(client1).toBe(client2);
    });
  });

  describe('createCustomer', () => {
    it('should create a Stripe customer with email', async () => {
      const mockCustomer = {
        id: 'cus_mock123',
        name: 'Test Org',
      };

      mockStripeInstance.customers.create.mockResolvedValue(mockCustomer);

      const customerId = await createCustomer('org-uuid', 'Test Org', 'test@example.com');

      expect(customerId).toBe('cus_mock123');
      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith({
        name: 'Test Org',
        email: 'test@example.com',
        metadata: { orgId: 'org-uuid' },
      });
    });

    it('should create customer without email', async () => {
      const mockCustomer = {
        id: 'cus_mock456',
        name: 'Test Org',
      };

      mockStripeInstance.customers.create.mockResolvedValue(mockCustomer);

      const customerId = await createCustomer('org-uuid', 'Test Org');

      expect(customerId).toBe('cus_mock456');
      expect(mockStripeInstance.customers.create).toHaveBeenCalledWith({
        name: 'Test Org',
        metadata: { orgId: 'org-uuid' },
      });
    });

    it('should throw StripeServiceError on Stripe API error', async () => {
      const stripeError = new Stripe.errors.StripeError({
        type: 'api_error',
        message: 'API Error',
      } as any);

      mockStripeInstance.customers.create.mockRejectedValue(stripeError);

      await expect(createCustomer('org-uuid', 'Test Org')).rejects.toThrow(
        StripeServiceError
      );
    });
  });

  describe('createCheckoutSession', () => {
    it('should create a checkout session', async () => {
      const mockSession = {
        id: 'cs_mock123',
        url: 'https://checkout.stripe.com/session123',
      };

      mockStripeInstance.checkout.sessions.create.mockResolvedValue(mockSession);

      const url = await createCheckoutSession({
        customerId: 'cus_mock',
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
      });

      expect(url).toBe('https://checkout.stripe.com/session123');
      expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith({
        customer: 'cus_mock',
        mode: 'setup',
        success_url: 'https://example.com/success',
        cancel_url: 'https://example.com/cancel',
        payment_method_types: ['card'],
      });
    });

    it('should support different modes', async () => {
      const mockSession = {
        id: 'cs_mock456',
        url: 'https://checkout.stripe.com/session456',
      };

      mockStripeInstance.checkout.sessions.create.mockResolvedValue(mockSession);

      const url = await createCheckoutSession({
        customerId: 'cus_mock',
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
        mode: 'subscription',
      });

      expect(url).toBe('https://checkout.stripe.com/session456');
      expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'subscription' })
      );
    });

    it('should throw StripeServiceError when no URL is returned', async () => {
      const mockSession = {
        id: 'cs_mock789',
        url: null,
      };

      mockStripeInstance.checkout.sessions.create.mockResolvedValue(mockSession);

      await expect(
        createCheckoutSession({
          customerId: 'cus_mock',
          successUrl: 'https://example.com/success',
          cancelUrl: 'https://example.com/cancel',
        })
      ).rejects.toThrow('Checkout session created but no URL returned');
    });
  });

  describe('createUsageRecord (meter event)', () => {
    it('should create a meter event', async () => {
      const mockMeterEvent = {
        identifier: 'evt_mock123',
        event_name: 'token_usage',
        payload: {
          stripe_customer_id: 'cus_mock',
          value: '100',
        },
      };

      mockStripeInstance.billing.meterEvents.create.mockResolvedValue(mockMeterEvent);

      const result = await createUsageRecord({
        eventName: 'token_usage',
        stripeCustomerId: 'cus_mock',
        value: 100,
      });

      expect(result).toEqual(mockMeterEvent);
      expect(mockStripeInstance.billing.meterEvents.create).toHaveBeenCalledWith({
        event_name: 'token_usage',
        payload: {
          stripe_customer_id: 'cus_mock',
          value: '100',
        },
      });
    });

    it('should support optional identifier', async () => {
      const mockMeterEvent = {
        identifier: 'custom_id_123',
        event_name: 'token_usage',
      };

      mockStripeInstance.billing.meterEvents.create.mockResolvedValue(mockMeterEvent);

      await createUsageRecord({
        eventName: 'token_usage',
        stripeCustomerId: 'cus_mock',
        value: 50,
        identifier: 'custom_id_123',
      });

      expect(mockStripeInstance.billing.meterEvents.create).toHaveBeenCalledWith(
        expect.objectContaining({
          identifier: 'custom_id_123',
        })
      );
    });

    it('should support optional timestamp', async () => {
      const mockMeterEvent = {
        identifier: 'evt_mock456',
        timestamp: 1234567890,
      };

      mockStripeInstance.billing.meterEvents.create.mockResolvedValue(mockMeterEvent);

      await createUsageRecord({
        eventName: 'token_usage',
        stripeCustomerId: 'cus_mock',
        value: 75,
        timestamp: 1234567890,
      });

      expect(mockStripeInstance.billing.meterEvents.create).toHaveBeenCalledWith(
        expect.objectContaining({
          timestamp: 1234567890,
        })
      );
    });

    it('should throw StripeServiceError on API error', async () => {
      const stripeError = new Stripe.errors.StripeError({
        type: 'api_error',
        message: 'Meter event failed',
      } as any);

      mockStripeInstance.billing.meterEvents.create.mockRejectedValue(stripeError);

      await expect(
        createUsageRecord({
          eventName: 'token_usage',
          stripeCustomerId: 'cus_mock',
          value: 100,
        })
      ).rejects.toThrow(StripeServiceError);
    });
  });

  describe('verifyWebhookSignature', () => {
    it('should verify and return event', () => {
      const mockEvent = {
        id: 'evt_mock',
        type: 'checkout.session.completed',
      };

      mockStripeInstance.webhooks.constructEvent.mockReturnValue(mockEvent);

      const result = verifyWebhookSignature(
        Buffer.from('payload'),
        'stripe-signature'
      );

      expect(result).toEqual(mockEvent);
    });

    it('should throw StripeServiceError on invalid signature', () => {
      const signatureError = new Stripe.errors.StripeSignatureVerificationError({
        message: 'Invalid signature',
      } as any);

      mockStripeInstance.webhooks.constructEvent.mockImplementation(() => {
        throw signatureError;
      });

      expect(() =>
        verifyWebhookSignature(Buffer.from('payload'), 'invalid-signature')
      ).toThrow(StripeServiceError);
    });
  });

  describe('getCustomer', () => {
    it('should return customer when found', async () => {
      const mockCustomer = {
        id: 'cus_mock',
        name: 'Test Customer',
        deleted: undefined,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue(mockCustomer);

      const customer = await getCustomer('cus_mock');

      expect(customer).toEqual(mockCustomer);
    });

    it('should return null for deleted customer', async () => {
      const mockDeletedCustomer = {
        id: 'cus_deleted',
        deleted: true,
      };

      mockStripeInstance.customers.retrieve.mockResolvedValue(mockDeletedCustomer);

      const customer = await getCustomer('cus_deleted');

      expect(customer).toBeNull();
    });

    it('should return null for resource not found', async () => {
      const notFoundError = new Stripe.errors.StripeError({
        type: 'invalid_request_error',
        message: 'No such customer',
      } as any);
      (notFoundError as any).code = 'resource_missing';

      mockStripeInstance.customers.retrieve.mockRejectedValue(notFoundError);

      const customer = await getCustomer('cus_nonexistent');

      expect(customer).toBeNull();
    });
  });

  describe('StripeServiceError', () => {
    it('should include stripe error when provided', () => {
      const stripeError = new Stripe.errors.StripeError({
        type: 'api_error',
        message: 'API Error',
      } as any);

      const error = new StripeServiceError('Test error', stripeError);

      expect(error.message).toBe('Test error');
      expect(error.stripeError).toBe(stripeError);
      expect(error.name).toBe('StripeServiceError');
    });
  });
});
