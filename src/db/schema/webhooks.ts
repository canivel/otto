/**
 * Webhook schema
 * Represents webhook configurations for projects
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  index,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

/**
 * Webhooks table
 * Stores webhook configurations for project event notifications
 */
export const webhooks = pgTable(
  'webhooks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    url: varchar('url', { length: 2048 }).notNull(),
    secret: text('secret').notNull(), // Encrypted webhook secret for signature verification
    events: text('events').array().notNull(), // Array of event types: run.started, run.completed, etc.
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('webhooks_project_id_idx').on(table.projectId),
    index('webhooks_active_idx').on(table.active),
  ]
);

export type Webhook = typeof webhooks.$inferSelect;
export type NewWebhook = typeof webhooks.$inferInsert;
