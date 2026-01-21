/**
 * Billing service
 * Handles billing data retrieval from Stripe for payment methods, invoices, and billing summary
 */

import Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { organizations } from '../db/schema/index.js';
import { getStripeClient, StripeServiceError } from './stripeService.js';
import { getUsageAggregation } from './usageService.js';

/**
 * Payment method information (masked for security)
 */
export interface PaymentMethod {
  id: string;
  type: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
}

/**
 * Invoice information
 */
export interface Invoice {
  id: string;
  number: string | null;
  status: string;
  amountDue: number;
  amountPaid: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  paidAt: string | null;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
}

/**
 * Billing summary information
 */
export interface BillingSummary {
  currentPeriodStart: string;
  currentPeriodEnd: string;
  nextBillingDate: string | null;
  totalUsage: {
    runs: number;
    tokens: number;
    cost: number;
  };
  hasPaymentMethod: boolean;
  stripeCustomerId: string | null;
}

/**
 * Get the Stripe customer ID for an organization
 */
async function getOrgStripeCustomerId(orgId: string): Promise<string | null> {
  const db = getDb();
  const result = await db
    .select({ stripeCustomerId: organizations.stripeCustomerId })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  return result[0]?.stripeCustomerId ?? null;
}

/**
 * Get payment methods for an organization
 */
export async function getPaymentMethods(orgId: string): Promise<PaymentMethod[]> {
  const stripeCustomerId = await getOrgStripeCustomerId(orgId);
  if (!stripeCustomerId) {
    return [];
  }

  try {
    const stripe = getStripeClient();
    const paymentMethods = await stripe.paymentMethods.list({
      customer: stripeCustomerId,
      type: 'card',
    });

    // Get customer to find default payment method
    const customer = await stripe.customers.retrieve(stripeCustomerId);
    let defaultPaymentMethodId: string | null = null;
    if (!(customer as Stripe.DeletedCustomer).deleted) {
      const invoiceSettings = (customer as Stripe.Customer).invoice_settings;
      const defaultPm = invoiceSettings?.default_payment_method;
      if (typeof defaultPm === 'string') {
        defaultPaymentMethodId = defaultPm;
      } else if (defaultPm && typeof defaultPm === 'object') {
        defaultPaymentMethodId = defaultPm.id;
      }
    }

    return paymentMethods.data.map((pm) => ({
      id: pm.id,
      type: pm.type,
      brand: pm.card?.brand ?? null,
      last4: pm.card?.last4 ?? null,
      expMonth: pm.card?.exp_month ?? null,
      expYear: pm.card?.exp_year ?? null,
      isDefault: pm.id === defaultPaymentMethodId,
    }));
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      throw new StripeServiceError(
        `Failed to get payment methods: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Get invoices for an organization
 */
export async function getInvoices(orgId: string, limit: number = 10): Promise<Invoice[]> {
  const stripeCustomerId = await getOrgStripeCustomerId(orgId);
  if (!stripeCustomerId) {
    return [];
  }

  try {
    const stripe = getStripeClient();
    const invoices = await stripe.invoices.list({
      customer: stripeCustomerId,
      limit,
    });

    return invoices.data.map((inv) => ({
      id: inv.id,
      number: inv.number,
      status: inv.status ?? 'unknown',
      amountDue: inv.amount_due,
      amountPaid: inv.amount_paid,
      currency: inv.currency,
      periodStart: new Date(inv.period_start * 1000).toISOString(),
      periodEnd: new Date(inv.period_end * 1000).toISOString(),
      createdAt: new Date(inv.created * 1000).toISOString(),
      paidAt: inv.status_transitions?.paid_at
        ? new Date(inv.status_transitions.paid_at * 1000).toISOString()
        : null,
      hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
      invoicePdfUrl: inv.invoice_pdf ?? null,
    }));
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      throw new StripeServiceError(
        `Failed to get invoices: ${error.message}`,
        error
      );
    }
    throw error;
  }
}

/**
 * Get billing summary for an organization
 */
export async function getBillingSummary(orgId: string): Promise<BillingSummary> {
  // Calculate current billing period (calendar month)
  const now = new Date();
  const currentPeriodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const currentPeriodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const nextBillingDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // Get usage aggregation for the current period
  const usage = await getUsageAggregation(orgId, currentPeriodStart, currentPeriodEnd);

  // Get Stripe customer ID and payment methods
  const stripeCustomerId = await getOrgStripeCustomerId(orgId);
  let hasPaymentMethod = false;

  if (stripeCustomerId) {
    try {
      const stripe = getStripeClient();
      const paymentMethods = await stripe.paymentMethods.list({
        customer: stripeCustomerId,
        type: 'card',
        limit: 1,
      });
      hasPaymentMethod = paymentMethods.data.length > 0;
    } catch {
      // Stripe not configured or error - assume no payment method
    }
  }

  return {
    currentPeriodStart: currentPeriodStart.toISOString(),
    currentPeriodEnd: currentPeriodEnd.toISOString(),
    nextBillingDate: nextBillingDate.toISOString(),
    totalUsage: {
      runs: usage.recordCount,
      tokens: usage.totalTokens,
      cost: usage.totalCost,
    },
    hasPaymentMethod,
    stripeCustomerId,
  };
}
