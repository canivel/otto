/**
 * Stripe service
 * Handles Stripe integration for billing and payments
 */

import Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import { config } from '../config/index.js';
import { getDb } from '../db/index.js';
import { organizations } from '../db/schema/index.js';

/**
 * Stripe client instance (lazy initialization)
 */
let stripeClient: Stripe | null = null;

/**
 * Get the Stripe client instance
 * Throws if STRIPE_SECRET_KEY is not configured
 */
export function getStripeClient(): Stripe {
  if (!stripeClient) {
    if (!config.stripe.secretKey) {
      throw new Error('Stripe is not configured: STRIPE_SECRET_KEY is required');
    }
    stripeClient = new Stripe(config.stripe.secretKey);
  }
  return stripeClient;
}

/**
 * Error thrown when Stripe API operations fail
 */
export class StripeServiceError extends Error {
  constructor(
    message: string,
    public readonly stripeError?: Stripe.errors.StripeError
  ) {
    super(message);
    this.name = 'StripeServiceError';
  }
}

/**
 * Create a Stripe customer for an organization
 *
 * @param orgId - The local organization ID (UUID)
 * @param name - The organization name
 * @param email - Optional email for the customer
 * @returns The created Stripe customer ID
 * @throws StripeServiceError if Stripe API fails
 */
export async function createCustomer(
  orgId: string,
  name: string,
  email?: string
): Promise<string> {
  try {
    const stripe = getStripeClient();

    const customerParams: Stripe.CustomerCreateParams = {
      name,
      metadata: {
        orgId,
      },
    };

    // Only add email if provided
    if (email) {
      customerParams.email = email;
    }

    const customer = await stripe.customers.create(customerParams);

    // Update the organization with the Stripe customer ID
    const db = getDb();
    await db
      .update(organizations)
      .set({
        stripeCustomerId: customer.id,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, orgId));

    return customer.id;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      throw new StripeServiceError(
        `Failed to create Stripe customer: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Options for creating a checkout session
 */
export interface CheckoutSessionOptions {
  customerId: string;
  successUrl: string;
  cancelUrl: string;
  mode?: 'setup' | 'subscription' | 'payment';
}

/**
 * Create a Stripe checkout session for adding a payment method
 *
 * @param options - Checkout session configuration
 * @returns The checkout session URL
 * @throws StripeServiceError if Stripe API fails
 */
export async function createCheckoutSession(
  options: CheckoutSessionOptions
): Promise<string> {
  const { customerId, successUrl, cancelUrl, mode = 'setup' } = options;

  try {
    const stripe = getStripeClient();

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode,
      success_url: successUrl,
      cancel_url: cancelUrl,
      // For 'setup' mode, we're collecting payment method for future use
      payment_method_types: ['card'],
    });

    if (!session.url) {
      throw new StripeServiceError('Checkout session created but no URL returned');
    }

    return session.url;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      throw new StripeServiceError(
        `Failed to create checkout session: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Options for creating a meter event (usage-based billing)
 */
export interface MeterEventOptions {
  /** The name of the meter event (corresponds to event_name on the meter) */
  eventName: string;
  /** The Stripe customer ID */
  stripeCustomerId: string;
  /** The value to record (e.g., tokens used) */
  value: number;
  /** Optional unique identifier for deduplication */
  identifier?: string;
  /** Optional timestamp (seconds since Unix epoch, defaults to now) */
  timestamp?: number;
}

/**
 * Create a meter event for usage-based billing
 * Uses the Stripe Billing Meters API (new in Stripe v20+)
 *
 * @param options - Meter event configuration
 * @returns The created meter event
 * @throws StripeServiceError if Stripe API fails
 */
export async function createUsageRecord(
  options: MeterEventOptions
): Promise<Stripe.Billing.MeterEvent> {
  const {
    eventName,
    stripeCustomerId,
    value,
    identifier,
    timestamp,
  } = options;

  try {
    const stripe = getStripeClient();

    const params: Stripe.Billing.MeterEventCreateParams = {
      event_name: eventName,
      payload: {
        stripe_customer_id: stripeCustomerId,
        value: String(value),
      },
    };

    if (identifier) {
      params.identifier = identifier;
    }

    if (timestamp) {
      params.timestamp = timestamp;
    }

    const meterEvent = await stripe.billing.meterEvents.create(params);

    return meterEvent;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      throw new StripeServiceError(
        `Failed to create meter event: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Verify a Stripe webhook signature
 *
 * @param payload - The raw request body
 * @param signature - The Stripe-Signature header value
 * @returns The verified webhook event
 * @throws StripeServiceError if signature verification fails
 */
export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string
): Stripe.Event {
  if (!config.stripe.webhookSecret) {
    throw new StripeServiceError(
      'Stripe webhook secret is not configured: STRIPE_WEBHOOK_SECRET is required'
    );
  }

  try {
    const stripe = getStripeClient();
    return stripe.webhooks.constructEvent(
      payload,
      signature,
      config.stripe.webhookSecret
    );
  } catch (error) {
    if (error instanceof Stripe.errors.StripeSignatureVerificationError) {
      throw new StripeServiceError(
        `Webhook signature verification failed: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Get a Stripe customer by ID
 *
 * @param customerId - The Stripe customer ID
 * @returns The Stripe customer or null if not found
 */
export async function getCustomer(
  customerId: string
): Promise<Stripe.Customer | null> {
  try {
    const stripe = getStripeClient();
    const customer = await stripe.customers.retrieve(customerId);

    // Check if customer is deleted
    if ((customer as Stripe.DeletedCustomer).deleted) {
      return null;
    }

    return customer as Stripe.Customer;
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeError &&
      error.code === 'resource_missing'
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Get or create a Stripe customer for an organization
 *
 * @param orgId - The local organization ID
 * @param name - The organization name (used if creating)
 * @param email - Optional email (used if creating)
 * @returns The Stripe customer ID
 */
export async function getOrCreateCustomer(
  orgId: string,
  name: string,
  email?: string
): Promise<string> {
  const db = getDb();

  // Check if org already has a Stripe customer
  const orgs = await db
    .select({ stripeCustomerId: organizations.stripeCustomerId })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  const org = orgs[0];
  if (org?.stripeCustomerId) {
    // Verify the customer still exists in Stripe
    const customer = await getCustomer(org.stripeCustomerId);
    if (customer) {
      return org.stripeCustomerId;
    }
    // Customer was deleted in Stripe, create a new one
  }

  // Create new customer
  return createCustomer(orgId, name, email);
}
