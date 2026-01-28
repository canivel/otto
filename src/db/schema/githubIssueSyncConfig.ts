/**
 * GitHub Issue Sync Configuration schema
 * Stores sync settings for GitHub issues per project
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  pgEnum,
  index,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

/**
 * Issue sync direction enum
 * Controls the direction of synchronization between Otto and GitHub
 */
export const issueSyncDirectionEnum = pgEnum('issue_sync_direction', [
  'import_only',   // Only import issues from GitHub to Otto
  'export_only',   // Only export feature requests to GitHub issues
  'bidirectional', // Full two-way sync
]);

/**
 * GitHub issue sync config table
 * Stores configuration for syncing GitHub issues with feature requests
 */
export const githubIssueSyncConfig = pgTable(
  'github_issue_sync_config',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' })
      .unique(),

    // Sync settings
    enabled: boolean('enabled').notNull().default(false),
    syncDirection: issueSyncDirectionEnum('sync_direction').notNull().default('bidirectional'),

    // Filter settings - which issues to sync
    labelFilter: text('label_filter').array(), // Only sync issues with these labels (empty = all)
    autoCreateFromLabels: text('auto_create_from_labels').array(), // Labels that auto-create feature requests
    completionLabel: varchar('completion_label', { length: 255 }).default('done'), // Label to add on completion

    // Webhook tracking
    webhookId: varchar('webhook_id', { length: 255 }), // GitHub webhook ID
    webhookSecret: text('webhook_secret'), // Encrypted webhook secret for verification

    // Timestamps
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('github_issue_sync_config_project_idx').on(table.projectId),
    index('github_issue_sync_config_enabled_idx').on(table.enabled),
  ]
);

export type GitHubIssueSyncConfig = typeof githubIssueSyncConfig.$inferSelect;
export type NewGitHubIssueSyncConfig = typeof githubIssueSyncConfig.$inferInsert;
