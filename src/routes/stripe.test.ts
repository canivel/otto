/**
 * Tests for Stripe routes
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { stripeRouter } from './stripe.js';

// Mock @clerk/express
vi.mock('@clerk/express', () => ({
  clerkMiddleware: vi.fn(
    () =>
      (_req: unknown, _res: unknown, next: () => void): void =>
        next()
  ),
  getAuth: vi.fn(),
}));

// Mock user service
vi.mock('../services/userService.js', () => ({
  getUserByClerkId: vi.fn(),
}));

// Mock organization service
vi.mock('../services/organizationService.js', () => ({
  getOrgByClerkId: vi.fn(),
  getOrgById: vi.fn(),
  getMembership: vi.fn(),
}));

// Mock stripe service
vi.mock('../services/stripeService.js', () => ({
  getOrCreateCustomer: vi.fn(),
  createCheckoutSession: vi.fn(),
  verifyWebhookSignature: vi.fn(),
  StripeServiceError: class StripeServiceError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'StripeServiceError';
    }
  },
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';
import {
  getOrCreateCustomer,
  createCheckoutSession,
  verifyWebhookSignature,
  StripeServiceError,
} from '../services/stripeService.js';

describe('stripe routes', () => {
  let app: express.Application;

  const mockAuthenticatedUser = (overrides = {}) => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'user_123',
      sessionId: 'sess_123',
      sessionClaims: null,
      actor: null,
      orgId: 'org_clerk_123',
      orgRole: 'org:member',
      orgSlug: 'test-org',
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
      ...overrides,
    } as any);
  };

  const mockUnauthenticated = () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: null,
      sessionId: null,
      sessionClaims: null,
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: null,
      tokenType: null,
      isAuthenticated: false,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    } as any);
  };

  const mockUser = {
    id: 'user-uuid',
    email: 'test@example.com',
    name: 'Test User',
    clerkUserId: 'user_123',
    avatarUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockOrg = {
    id: 'org-uuid',
    name: 'Test Org',
    slug: 'test-org',
    clerkOrgId: 'org_clerk_123',
    stripeCustomerId: 'cus_mock',
    plan: 'free' as const,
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

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/stripe', stripeRouter);
  });

  describe('POST /api/stripe/checkout', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .post('/api/stripe/checkout')
        .send({
          successUrl: 'https://example.com/success',
          cancelUrl: 'https://example.com/cancel',
        });

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockAuthenticatedUser({ orgId: null });
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/stripe/checkout')
        .send({
          successUrl: 'https://example.com/success',
          cancelUrl: 'https://example.com/cancel',
        });

      expect(response.status).toBe(400);
    });

    it('should return 400 when successUrl is missing', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app).post('/api/stripe/checkout').send({
        cancelUrl: 'https://example.com/cancel',
      });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('successUrl');
    });

    it('should return 400 when cancelUrl is missing', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app).post('/api/stripe/checkout').send({
        successUrl: 'https://example.com/success',
      });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('cancelUrl');
    });

    it('should create checkout session successfully', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(getOrCreateCustomer).mockResolvedValue('cus_mock');
      vi.mocked(createCheckoutSession).mockResolvedValue(
        'https://checkout.stripe.com/session123'
      );

      const response = await request(app).post('/api/stripe/checkout').send({
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
      });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty(
        'url',
        'https://checkout.stripe.com/session123'
      );
      expect(getOrCreateCustomer).toHaveBeenCalledWith('org-uuid', 'Test Org');
      expect(createCheckoutSession).toHaveBeenCalledWith({
        customerId: 'cus_mock',
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
        mode: 'setup',
      });
    });

    it('should support different checkout modes', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(getOrCreateCustomer).mockResolvedValue('cus_mock');
      vi.mocked(createCheckoutSession).mockResolvedValue(
        'https://checkout.stripe.com/session456'
      );

      const response = await request(app).post('/api/stripe/checkout').send({
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
        mode: 'subscription',
      });

      expect(response.status).toBe(200);
      expect(createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'subscription' })
      );
    });

    it('should return 400 for invalid mode', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app).post('/api/stripe/checkout').send({
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
        mode: 'invalid',
      });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
    });

    it('should return 500 on Stripe API error', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(getOrCreateCustomer).mockRejectedValue(
        new StripeServiceError('Stripe API error')
      );

      const response = await request(app).post('/api/stripe/checkout').send({
        successUrl: 'https://example.com/success',
        cancelUrl: 'https://example.com/cancel',
      });

      expect(response.status).toBe(500);
      expect(response.body).toHaveProperty('error', 'StripeError');
    });
  });

  describe('POST /api/stripe/webhook', () => {
    it('should return 400 when Stripe-Signature header is missing', async () => {
      const response = await request(app)
        .post('/api/stripe/webhook')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ type: 'test' }));

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingSignature');
    });

    it('should return 200 for valid webhook', async () => {
      const mockEvent = {
        id: 'evt_mock',
        type: 'checkout.session.completed',
        data: {
          object: {
            customer: 'cus_mock',
          },
        },
      };

      vi.mocked(verifyWebhookSignature).mockReturnValue(mockEvent as any);

      const response = await request(app)
        .post('/api/stripe/webhook')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', 'valid_signature')
        .send(JSON.stringify({ type: 'test' }));

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ received: true });
    });

    it('should return 400 for invalid signature', async () => {
      vi.mocked(verifyWebhookSignature).mockImplementation(() => {
        throw new StripeServiceError('Invalid signature');
      });

      const response = await request(app)
        .post('/api/stripe/webhook')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', 'invalid_signature')
        .send(JSON.stringify({ type: 'test' }));

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'WebhookVerificationFailed');
    });

    it('should handle different event types gracefully', async () => {
      const eventTypes = [
        'checkout.session.completed',
        'customer.subscription.created',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'invoice.paid',
        'invoice.payment_failed',
        'some.unknown.event',
      ];

      for (const eventType of eventTypes) {
        const mockEvent = {
          id: 'evt_mock',
          type: eventType,
          data: { object: {} },
        };

        vi.mocked(verifyWebhookSignature).mockReturnValue(mockEvent as any);

        const response = await request(app)
          .post('/api/stripe/webhook')
          .set('Content-Type', 'application/json')
          .set('Stripe-Signature', 'valid_signature')
          .send(JSON.stringify({ type: eventType }));

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ received: true });
      }
    });
  });
});
