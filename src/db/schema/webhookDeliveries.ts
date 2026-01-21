/**
 * Webhook Delivery schema
 * Represents webhook delivery attempts and their responses
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { webhooks } from './webhooks.js';

/**
 * Webhook Deliveries table
 * Logs all webhook delivery attempts with request/response data
 */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    webhookId: uuid('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    event: varchar('event', { length: 100 }).notNull(), // Event type: run.started, run.completed, etc.
    payload: jsonb('payload').notNull(), // The webhook payload sent
    responseStatus: integer('response_status'), // HTTP response status code
    responseBody: text('response_body'), // Response body from the webhook endpoint
    deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('webhook_deliveries_webhook_id_idx').on(table.webhookId),
    index('webhook_deliveries_event_idx').on(table.event),
    index('webhook_deliveries_delivered_at_idx').on(table.deliveredAt),
  ]
);

export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
export type NewWebhookDelivery = typeof webhookDeliveries.$inferInsert;
