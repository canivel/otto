/**
 * Feature Request schema
 * Represents feature requests or issues that trigger the Otto process on existing projects
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  bigint,
  pgEnum,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { prds } from './prds.js';
import { users } from './users.js';

/**
 * Feature request source enum
 * Tracks where the feature request originated
 */
export const featureRequestSourceEnum = pgEnum('feature_request_source', [
  'manual',
  'github_issue',
]);

/**
 * Feature request status enum
 * Tracks the lifecycle of a feature request through processing
 */
export const featureRequestStatusEnum = pgEnum('feature_request_status', [
  'pending',        // Awaiting processing
  'processing',     // PM Agent working on it
  'prd_generated',  // Mini-PRD created
  'stories_created', // Stories extracted and created
  'in_progress',    // At least one story being worked on
  'completed',      // All stories done
  'rejected',       // Manually rejected/closed
]);

/**
 * Feature requests table
 * Stores feature requests and GitHub issues that trigger Otto development
 */
export const featureRequests = pgTable(
  'feature_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),

    // Source tracking
    source: featureRequestSourceEnum('source').notNull().default('manual'),
    githubIssueId: bigint('github_issue_id', { mode: 'number' }),
    githubIssueNumber: integer('github_issue_number'),
    githubIssueUrl: varchar('github_issue_url', { length: 2048 }),

    // Content
    title: varchar('title', { length: 500 }).notNull(),
    description: text('description'),
    labels: text('labels').array(),
    milestone: varchar('milestone', { length: 255 }),

    // Processing state
    status: featureRequestStatusEnum('status').notNull().default('pending'),

    // Generated content - links to the mini-PRD created for this feature
    miniPrdId: uuid('mini_prd_id').references(() => prds.id, { onDelete: 'set null' }),

    // Priority (0-100, higher = more urgent, matches story priority)
    priority: integer('priority').notNull().default(50),

    // Submitter info
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    githubAuthor: varchar('github_author', { length: 255 }),

    // Timestamps
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('feature_requests_project_id_idx').on(table.projectId),
    index('feature_requests_status_idx').on(table.status),
    index('feature_requests_github_issue_idx').on(table.githubIssueId),
    index('feature_requests_priority_status_idx').on(table.status, table.priority),
    // Ensure unique GitHub issue per project (only for non-null values)
    uniqueIndex('feature_requests_github_issue_unique')
      .on(table.projectId, table.githubIssueId),
  ]
);

export type FeatureRequest = typeof featureRequests.$inferSelect;
export type NewFeatureRequest = typeof featureRequests.$inferInsert;
