/**
 * RunLog schema
 * Represents log entries from agent execution runs
 */

import { pgTable, uuid, text, timestamp, pgEnum, index } from 'drizzle-orm/pg-core';
import { runs } from './runs.js';

/**
 * Log type enum
 */
export const logTypeEnum = pgEnum('log_type', ['stdout', 'stderr', 'system']);

/**
 * RunLogs table
 * Stores log entries for runs with efficient retrieval by runId and timestamp
 */
export const runLogs = pgTable(
  'run_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
    type: logTypeEnum('type').notNull(),
    content: text('content').notNull(),
  },
  (table) => [
    // Composite index for efficient log retrieval ordered by timestamp
    index('run_logs_run_id_timestamp_idx').on(table.runId, table.timestamp),
    index('run_logs_type_idx').on(table.type),
  ]
);

export type RunLog = typeof runLogs.$inferSelect;
export type NewRunLog = typeof runLogs.$inferInsert;
