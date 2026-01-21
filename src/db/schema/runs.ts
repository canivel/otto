/**
 * Run schema
 * Represents an agent execution run for a project
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  pgEnum,
  index,
  integer,
  numeric,
  jsonb,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { stories } from './stories.js';

/**
 * Run status enum
 */
export const runStatusEnum = pgEnum('run_status', [
  'pending',
  'running',
  'success',
  'failed',
  'cancelled',
]);

/**
 * Runs table
 * Tracks agent execution runs linked to projects and optionally stories
 */
export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    storyId: uuid('story_id').references(() => stories.id, { onDelete: 'set null' }),
    status: runStatusEnum('status').notNull().default('pending'),
    agent: varchar('agent', { length: 50 }).notNull(), // Uses existing agent enum values: 'claude' | 'openai'
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    tokensUsed: integer('tokens_used'),
    cost: numeric('cost', { precision: 10, scale: 4 }), // e.g., 0.0150 for $0.015
    commitSha: varchar('commit_sha', { length: 40 }),
    errorMessage: text('error_message'),
    metadata: jsonb('metadata'), // Flexible JSONB field for additional run data
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('runs_project_id_idx').on(table.projectId),
    index('runs_story_id_idx').on(table.storyId),
    index('runs_status_idx').on(table.status),
    index('runs_created_at_idx').on(table.createdAt),
  ]
);

export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;
