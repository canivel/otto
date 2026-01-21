/**
 * Stripe routes
 * Handles Stripe billing endpoints including checkout sessions and webhooks
 */

import { Router, Request, Response } from 'express';
import express from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  createCheckoutSession,
  getOrCreateCustomer,
  verifyWebhookSignature,
  StripeServiceError,
} from '../services/stripeService.js';

const router = Router();

/**
 * POST /api/stripe/checkout
 * Create a Stripe checkout session for adding a payment method
 *
 * Request body:
 *   - successUrl: string - URL to redirect to on successful checkout
 *   - cancelUrl: string - URL to redirect to on cancelled checkout
 *   - mode?: 'setup' | 'subscription' | 'payment' - Checkout mode (default: 'setup')
 *
 * Returns:
 *   - url: string - The checkout session URL to redirect to
 */
async function checkoutHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { successUrl, cancelUrl, mode } = req.body as {
      successUrl?: string;
      cancelUrl?: string;
      mode?: 'setup' | 'subscription' | 'payment';
    };

    // Validate required fields
    if (!successUrl || typeof successUrl !== 'string') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'successUrl is required',
      });
      return;
    }

    if (!cancelUrl || typeof cancelUrl !== 'string') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'cancelUrl is required',
      });
      return;
    }

    // Validate mode if provided
    if (mode && !['setup', 'subscription', 'payment'].includes(mode)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'mode must be one of: setup, subscription, payment',
      });
      return;
    }

    // Get or create Stripe customer for this org
    const customerId = await getOrCreateCustomer(org.id, org.name);

    // Create checkout session
    const url = await createCheckoutSession({
      customerId,
      successUrl,
      cancelUrl,
      mode: mode ?? 'setup',
    });

    res.status(200).json({ url });
  } catch (error) {
    if (error instanceof StripeServiceError) {
      res.status(500).json({
        error: 'StripeError',
        message: error.message,
      });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to create checkout session';
    res.status(500).json({
      error: 'CheckoutFailed',
      message,
    });
  }
}

/**
 * POST /api/stripe/webhook
 * Handle Stripe webhook events
 *
 * Note: This endpoint must receive the raw body for signature verification.
 * The main express.json() middleware should be skipped for this route.
 *
 * Stripe-Signature header is required for verification.
 */
function webhookHandler(req: Request, res: Response): void {
  try {
    const signature = req.headers['stripe-signature'];

    if (!signature || typeof signature !== 'string') {
      res.status(400).json({
        error: 'MissingSignature',
        message: 'Stripe-Signature header is required',
      });
      return;
    }

    // Verify the webhook signature and parse the event
    // req.body should be the raw body (Buffer) here
    const event = verifyWebhookSignature(req.body as Buffer, signature);

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed': {
        // Payment method was successfully added
        // The customer ID is in event.data.object.customer
        // You could update organization payment status here
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        // Subscription was created or updated
        break;
      }

      case 'customer.subscription.deleted': {
        // Subscription was cancelled
        break;
      }

      case 'invoice.paid': {
        // Invoice was paid successfully
        break;
      }

      case 'invoice.payment_failed': {
        // Payment failed
        // You could notify the organization or update their status
        break;
      }

      default:
        // Unhandled event type - that's okay, just acknowledge receipt
        break;
    }

    // Always return 200 to acknowledge receipt
    res.status(200).json({ received: true });
  } catch (error) {
    if (error instanceof StripeServiceError) {
      // Signature verification failed
      res.status(400).json({
        error: 'WebhookVerificationFailed',
        message: error.message,
      });
      return;
    }
    const message = error instanceof Error ? error.message : 'Webhook processing failed';
    res.status(500).json({
      error: 'WebhookFailed',
      message,
    });
  }
}

// POST /api/stripe/checkout - requires org context (authentication)
router.post('/checkout', requireOrgContext, (req: Request, res: Response): void => {
  void checkoutHandler(req, res);
});

// POST /api/stripe/webhook - uses raw body for signature verification
// This needs special handling - the route will use express.raw() middleware
router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  (req: Request, res: Response): void => {
    void webhookHandler(req, res);
  }
);

export { router as stripeRouter };
