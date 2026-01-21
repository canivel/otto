/**
 * GitHub Installation schema
 * Represents GitHub App installations linked to organizations
 */

import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  bigint,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';

/**
 * GitHub Installations table
 * Stores GitHub App installation data for repository access
 */
export const githubInstallations = pgTable(
  'github_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    installationId: bigint('installation_id', { mode: 'number' }).notNull().unique(),
    accountLogin: varchar('account_login', { length: 255 }).notNull(),
    accountType: varchar('account_type', { length: 50 }).notNull(), // 'User' or 'Organization'
    permissions: jsonb('permissions'), // GitHub App permissions granted
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('github_installations_org_id_idx').on(table.orgId),
    index('github_installations_installation_id_idx').on(table.installationId),
  ]
);

export type GitHubInstallation = typeof githubInstallations.$inferSelect;
export type NewGitHubInstallation = typeof githubInstallations.$inferInsert;
