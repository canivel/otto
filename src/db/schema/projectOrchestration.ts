/**
 * Project Orchestration schema
 * Tracks orchestration state for each project - whether it's actively being worked on,
 * paused, blocked, or completed.
 */

import {
  pgTable,
  uuid,
  integer,
  timestamp,
  text,
  pgEnum,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { runs } from './runs.js';

/**
 * Orchestration status enum
 */
export const orchestrationStatusEnum = pgEnum('orchestration_status', [
  'active',     // Project is actively being worked on by agents
  'paused',     // Paused by user/admin - no new work will be picked up
  'blocked',    // All available stories are blocked or waiting on dependencies
  'completed',  // All stories are done
]);

/**
 * Project Orchestration table
 * Tracks the autonomous orchestration state for each project
 */
export const projectOrchestration = pgTable(
  'project_orchestration',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    status: orchestrationStatusEnum('status').notNull().default('paused'),
    currentRunId: uuid('current_run_id')
      .references(() => runs.id, { onDelete: 'set null' }),
    maxConcurrentRuns: integer('max_concurrent_runs').notNull().default(1),
    activeRunCount: integer('active_run_count').notNull().default(0),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }),
    pausedReason: text('paused_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('project_orchestration_status_idx').on(table.status),
    index('project_orchestration_project_id_idx').on(table.projectId),
    unique('project_orchestration_project_unique').on(table.projectId),
  ]
);

export type ProjectOrchestration = typeof projectOrchestration.$inferSelect;
export type NewProjectOrchestration = typeof projectOrchestration.$inferInsert;
export type OrchestrationStatus = (typeof orchestrationStatusEnum.enumValues)[number];
