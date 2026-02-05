/**
 * Bug Reports schema
 * User-submitted bugs/errors that get triaged by PM agent
 */

import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  index,
  pgEnum,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { stories } from './stories.js';

/**
 * Bug severity enum
 */
export const bugSeverityEnum = pgEnum('bug_severity', [
  'critical',
  'high',
  'medium',
  'low',
]);

/**
 * Bug status enum
 */
export const bugStatusEnum = pgEnum('bug_status', [
  'new',
  'triaging',
  'triaged',
  'story_created',
  'resolved',
  'wont_fix',
]);

/**
 * Bug reports table
 */
export const bugReports = pgTable(
  'bug_reports',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Project this bug belongs to */
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),

    /** Bug title */
    title: text('title').notNull(),

    /** Detailed description */
    description: text('description').notNull(),

    /** Error logs (pasted by user) */
    errorLogs: text('error_logs'),

    /** Reproduction steps */
    reproSteps: text('repro_steps'),

    /** Severity classification */
    severity: bugSeverityEnum('severity').notNull().default('medium'),

    /** Bug status */
    status: bugStatusEnum('status').notNull().default('new'),

    /** PM agent's analysis */
    pmAnalysis: text('pm_analysis'),

    /** Story created from this bug */
    storyId: uuid('story_id').references(() => stories.id, { onDelete: 'set null' }),

    /** Priority assigned by PM (0-100) */
    priority: integer('priority'),

    /** Creation timestamp */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Last update timestamp */
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('bug_reports_project_id_idx').on(table.projectId),
    index('bug_reports_project_status_idx').on(table.projectId, table.status),
  ]
);

/** Type for a bug report record */
export type BugReport = typeof bugReports.$inferSelect;

/** Type for inserting a new bug report */
export type NewBugReport = typeof bugReports.$inferInsert;
