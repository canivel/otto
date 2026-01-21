/**
 * Webhook service
 * Handles CRUD operations for webhooks and webhook delivery with signature verification
 */

import { randomBytes, createHmac } from 'crypto';
import { eq, and, desc, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  webhooks,
  webhookDeliveries,
  auditLogs,
  type Webhook,
  type NewWebhook,
  type WebhookDelivery,
  type NewWebhookDelivery,
} from '../db/schema/index.js';

/**
 * Supported webhook events
 */
export const WEBHOOK_EVENTS = [
  'run.started',
  'run.completed',
  'run.failed',
  'story.completed',
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * Options for listing webhooks with pagination
 */
export interface ListWebhooksOptions {
  projectId: string;
  limit?: number;
  offset?: number;
}

/**
 * Result of listing webhooks with pagination info
 */
export interface ListWebhooksResult {
  webhooks: Webhook[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating a new webhook
 */
export interface CreateWebhookData {
  projectId: string;
  url: string;
  events: string[];
  active?: boolean;
}

/**
 * Data for updating an existing webhook
 */
export interface UpdateWebhookData {
  url?: string;
  events?: string[];
  active?: boolean;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Webhook payload for delivery
 */
export interface WebhookPayload {
  event: WebhookEvent;
  timestamp: string;
  data: Record<string, unknown>;
}

/**
 * Result of a webhook delivery attempt
 */
export interface DeliveryResult {
  success: boolean;
  deliveryId: string;
  responseStatus?: number;
  responseBody?: string;
  error?: string;
}

/**
 * Generate a secure webhook secret
 * @returns 32-byte hex string (64 characters)
 */
export function generateWebhookSecret(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Generate HMAC-SHA256 signature for webhook payload
 * @param payload - JSON string of the payload
 * @param secret - Webhook secret
 * @returns Signature in format "sha256=<hex>"
 */
export function generateSignature(payload: string, secret: string): string {
  const hmac = createHmac('sha256', secret);
  hmac.update(payload);
  return `sha256=${hmac.digest('hex')}`;
}

/**
 * Verify HMAC-SHA256 signature for webhook payload
 * @param payload - JSON string of the payload
 * @param signature - Signature to verify (format: "sha256=<hex>")
 * @param secret - Webhook secret
 * @returns true if signature is valid
 */
export function verifySignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  const expected = generateSignature(payload, secret);
  // Use timing-safe comparison to prevent timing attacks
  if (signature.length !== expected.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < signature.length; i++) {
    result |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Validate URL is a valid HTTPS endpoint
 * @param url - URL to validate
 * @returns true if valid
 */
export function isValidWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    // Allow http for localhost in development, require https otherwise
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validate webhook events
 * @param events - Array of event names
 * @returns true if all events are valid
 */
export function areValidEvents(events: string[]): boolean {
  if (!Array.isArray(events) || events.length === 0) {
    return false;
  }
  return events.every((e) => WEBHOOK_EVENTS.includes(e as WebhookEvent));
}

/**
 * Log an audit event for webhook mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'webhook',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * List webhooks for a project with pagination
 *
 * @param options - Listing options including projectId, limit, offset
 * @returns Paginated list of webhooks
 */
export async function listWebhooks(
  options: ListWebhooksOptions
): Promise<ListWebhooksResult> {
  const db = getDb();
  const { projectId, limit = 20, offset = 0 } = options;

  const webhookList = await db
    .select()
    .from(webhooks)
    .where(eq(webhooks.projectId, projectId))
    .orderBy(desc(webhooks.createdAt))
    .limit(limit)
    .offset(offset);

  const countResult = await db
    .select({ value: count() })
    .from(webhooks)
    .where(eq(webhooks.projectId, projectId));

  const total = countResult[0]?.value ?? 0;

  return {
    webhooks: webhookList,
    total,
    limit,
    offset,
  };
}

/**
 * Get a webhook by ID
 *
 * @param id - Webhook ID
 * @returns Webhook or null if not found
 */
export async function getWebhookById(id: string): Promise<Webhook | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(webhooks)
    .where(eq(webhooks.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a webhook by ID within a specific project
 *
 * @param id - Webhook ID
 * @param projectId - Project ID
 * @returns Webhook or null if not found or not in project
 */
export async function getWebhookByIdInProject(
  id: string,
  projectId: string
): Promise<Webhook | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.id, id), eq(webhooks.projectId, projectId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create a new webhook
 * Generates a secure secret for signature verification
 *
 * @param data - Webhook data
 * @param context - Audit context for logging
 * @returns Created webhook
 * @throws Error if URL is invalid or events are invalid
 */
export async function createWebhook(
  data: CreateWebhookData,
  context: AuditContext
): Promise<Webhook> {
  const db = getDb();

  // Validate URL
  if (!isValidWebhookUrl(data.url)) {
    const error = new Error(
      'Invalid webhook URL. Must be a valid HTTPS URL (or HTTP for localhost).'
    );
    (error as Error & { code: string }).code = 'INVALID_URL';
    throw error;
  }

  // Validate events
  if (!areValidEvents(data.events)) {
    const error = new Error(
      `Invalid webhook events. Allowed events: ${WEBHOOK_EVENTS.join(', ')}`
    );
    (error as Error & { code: string }).code = 'INVALID_EVENTS';
    throw error;
  }

  // Generate secret
  const secret = generateWebhookSecret();

  const newWebhook: NewWebhook = {
    projectId: data.projectId,
    url: data.url,
    secret,
    events: data.events,
    active: data.active ?? true,
  };

  const inserted = await db.insert(webhooks).values(newWebhook).returning();

  const webhook = inserted[0];
  if (!webhook) {
    throw new Error('Failed to create webhook');
  }

  // Log audit event
  await logAuditEvent(context, 'webhook.create', webhook.id, {
    url: webhook.url,
    events: webhook.events,
    projectId: data.projectId,
  });

  return webhook;
}

/**
 * Update an existing webhook
 *
 * @param id - Webhook ID
 * @param projectId - Project ID (for validation)
 * @param data - Update data
 * @param context - Audit context for logging
 * @returns Updated webhook
 * @throws Error if URL is invalid, events are invalid, or webhook not found
 */
export async function updateWebhook(
  id: string,
  projectId: string,
  data: UpdateWebhookData,
  context: AuditContext
): Promise<Webhook> {
  const db = getDb();

  // Verify webhook exists in the project
  const existing = await getWebhookByIdInProject(id, projectId);
  if (!existing) {
    const error = new Error('Webhook not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Validate URL if being changed
  if (data.url !== undefined && !isValidWebhookUrl(data.url)) {
    const error = new Error(
      'Invalid webhook URL. Must be a valid HTTPS URL (or HTTP for localhost).'
    );
    (error as Error & { code: string }).code = 'INVALID_URL';
    throw error;
  }

  // Validate events if being changed
  if (data.events !== undefined && !areValidEvents(data.events)) {
    const error = new Error(
      `Invalid webhook events. Allowed events: ${WEBHOOK_EVENTS.join(', ')}`
    );
    (error as Error & { code: string }).code = 'INVALID_EVENTS';
    throw error;
  }

  // Build update object
  const updateValues: Partial<NewWebhook> = {};
  if (data.url !== undefined) updateValues.url = data.url;
  if (data.events !== undefined) updateValues.events = data.events;
  if (data.active !== undefined) updateValues.active = data.active;

  const updated = await db
    .update(webhooks)
    .set(updateValues)
    .where(eq(webhooks.id, id))
    .returning();

  const webhook = updated[0];
  if (!webhook) {
    throw new Error('Failed to update webhook');
  }

  // Log audit event
  await logAuditEvent(context, 'webhook.update', webhook.id, {
    changes: data,
  });

  return webhook;
}

/**
 * Delete a webhook
 *
 * @param id - Webhook ID
 * @param projectId - Project ID (for validation)
 * @param context - Audit context for logging
 * @returns true if deleted, false if not found
 */
export async function deleteWebhook(
  id: string,
  projectId: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Verify webhook exists in the project
  const existing = await getWebhookByIdInProject(id, projectId);
  if (!existing) {
    return false;
  }

  await db.delete(webhooks).where(eq(webhooks.id, id));

  // Log audit event
  await logAuditEvent(context, 'webhook.delete', id, {
    url: existing.url,
    events: existing.events,
    projectId,
  });

  return true;
}

/**
 * Get active webhooks for a project that subscribe to a specific event
 *
 * @param projectId - Project ID
 * @param event - Event type
 * @returns Array of webhooks
 */
export async function getWebhooksForEvent(
  projectId: string,
  event: WebhookEvent
): Promise<Webhook[]> {
  const db = getDb();

  const result = await db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.projectId, projectId), eq(webhooks.active, true)));

  // Filter webhooks that have the event in their events array
  return result.filter((w) => w.events.includes(event));
}

/**
 * Log a webhook delivery attempt
 *
 * @param webhookId - Webhook ID
 * @param event - Event type
 * @param payload - Payload that was sent
 * @param responseStatus - HTTP response status (if received)
 * @param responseBody - Response body (if received)
 * @returns Created delivery record
 */
export async function logDelivery(
  webhookId: string,
  event: string,
  payload: Record<string, unknown>,
  responseStatus?: number,
  responseBody?: string
): Promise<WebhookDelivery> {
  const db = getDb();

  const newDelivery: NewWebhookDelivery = {
    webhookId,
    event,
    payload,
    responseStatus,
    responseBody,
  };

  const inserted = await db
    .insert(webhookDeliveries)
    .values(newDelivery)
    .returning();

  const delivery = inserted[0];
  if (!delivery) {
    throw new Error('Failed to log webhook delivery');
  }

  return delivery;
}

/**
 * Deliver a webhook to its configured URL
 * Signs the payload with HMAC-SHA256 and logs the delivery attempt
 *
 * @param webhook - Webhook configuration
 * @param payload - Payload to send
 * @returns Delivery result
 */
export async function deliverWebhook(
  webhook: Webhook,
  payload: WebhookPayload
): Promise<DeliveryResult> {
  const payloadString = JSON.stringify(payload);
  const signature = generateSignature(payloadString, webhook.secret);

  let responseStatus: number | undefined;
  let responseBody: string | undefined;
  let success = false;
  let error: string | undefined;

  try {
    const response = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Otto-Signature': signature,
        'X-Otto-Event': payload.event,
        'X-Otto-Delivery': crypto.randomUUID(),
      },
      body: payloadString,
      signal: AbortSignal.timeout(30000), // 30 second timeout
    });

    responseStatus = response.status;
    responseBody = await response.text();

    // Consider 2xx responses as successful
    success = responseStatus >= 200 && responseStatus < 300;
  } catch (err) {
    error = err instanceof Error ? err.message : 'Unknown error';
    success = false;
  }

  // Log the delivery attempt
  const delivery = await logDelivery(
    webhook.id,
    payload.event,
    payload as unknown as Record<string, unknown>,
    responseStatus,
    responseBody ?? error
  );

  const result: DeliveryResult = {
    success,
    deliveryId: delivery.id,
  };

  if (responseStatus !== undefined) {
    result.responseStatus = responseStatus;
  }
  if (responseBody !== undefined) {
    result.responseBody = responseBody;
  }
  if (error !== undefined) {
    result.error = error;
  }

  return result;
}

/**
 * Deliver a webhook with exponential backoff retry
 * Retries failed deliveries up to maxRetries times with increasing delays
 *
 * @param webhook - Webhook configuration
 * @param payload - Payload to send
 * @param maxRetries - Maximum number of retry attempts (default: 3)
 * @param baseDelayMs - Base delay in milliseconds (default: 1000)
 * @returns Final delivery result
 */
export async function deliverWebhookWithRetry(
  webhook: Webhook,
  payload: WebhookPayload,
  maxRetries: number = 3,
  baseDelayMs: number = 1000
): Promise<DeliveryResult> {
  let lastResult: DeliveryResult | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      // Exponential backoff: 1s, 2s, 4s, 8s, etc.
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    lastResult = await deliverWebhook(webhook, payload);

    if (lastResult.success) {
      return lastResult;
    }
  }

  // Return the last failed result
  return lastResult!;
}

/**
 * Trigger webhooks for a specific event
 * Finds all active webhooks subscribed to the event and delivers the payload
 *
 * @param projectId - Project ID
 * @param event - Event type
 * @param data - Event data
 * @param retry - Whether to retry failed deliveries (default: true)
 * @returns Array of delivery results
 */
export async function triggerWebhooks(
  projectId: string,
  event: WebhookEvent,
  data: Record<string, unknown>,
  retry: boolean = true
): Promise<DeliveryResult[]> {
  const activeWebhooks = await getWebhooksForEvent(projectId, event);

  if (activeWebhooks.length === 0) {
    return [];
  }

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  const deliverFn = retry ? deliverWebhookWithRetry : deliverWebhook;

  // Deliver to all webhooks concurrently
  const results = await Promise.all(
    activeWebhooks.map((webhook) => deliverFn(webhook, payload))
  );

  return results;
}

/**
 * Get webhook delivery history
 *
 * @param webhookId - Webhook ID
 * @param limit - Maximum number of deliveries to return
 * @param offset - Offset for pagination
 * @returns Array of delivery records
 */
export async function getDeliveryHistory(
  webhookId: string,
  limit: number = 50,
  offset: number = 0
): Promise<WebhookDelivery[]> {
  const db = getDb();

  return db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, webhookId))
    .orderBy(desc(webhookDeliveries.deliveredAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Get project ID from webhook ID
 * Useful for validation
 *
 * @param webhookId - Webhook ID
 * @returns Project ID or null if webhook not found
 */
export async function getProjectIdForWebhook(
  webhookId: string
): Promise<string | null> {
  const webhook = await getWebhookById(webhookId);
  return webhook?.projectId ?? null;
}
