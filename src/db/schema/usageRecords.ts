/**
 * UsageRecord schema
 * Tracks usage for billing and reporting purposes
 */

import { pgTable, uuid, timestamp, integer, numeric, index } from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';
import { runs } from './runs.js';

/**
 * UsageRecords table
 * Stores token usage and cost data per run for billing queries
 */
export const usageRecords = pgTable(
  'usage_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    tokensUsed: integer('tokens_used').notNull(),
    cost: numeric('cost', { precision: 10, scale: 4 }).notNull(), // e.g., 0.0150 for $0.015
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('usage_records_org_id_recorded_at_idx').on(table.orgId, table.recordedAt),
    index('usage_records_run_id_idx').on(table.runId),
  ]
);

export type UsageRecord = typeof usageRecords.$inferSelect;
export type NewUsageRecord = typeof usageRecords.$inferInsert;
