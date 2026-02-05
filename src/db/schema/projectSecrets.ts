/**
 * Project Secrets schema
 * Encrypted key-value store scoped to projects for runtime secrets (API keys, credentials)
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  unique,
  index,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

/**
 * Project secrets table
 * Stores encrypted environment variables scoped to each project
 */
export const projectSecrets = pgTable(
  'project_secrets',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Project this secret belongs to */
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),

    /** Secret key name (e.g., OPENWEATHER_API_KEY) */
    key: varchar('key', { length: 255 }).notNull(),

    /** Encrypted value (AES-256-GCM) */
    encryptedValue: text('encrypted_value').notNull(),

    /** Encryption initialization vector (hex) */
    encryptionIv: varchar('encryption_iv', { length: 32 }).notNull(),

    /** Encryption authentication tag (hex) */
    encryptionTag: varchar('encryption_tag', { length: 32 }).notNull(),

    /** Human-readable description of this secret */
    description: text('description'),

    /** Whether this secret is required for execution */
    isRequired: boolean('is_required').notNull().default(false),

    /** Source of the secret: user, pm_agent, deployment_sync */
    source: varchar('source', { length: 50 }).notNull().default('user'),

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
    unique('project_secrets_project_key_unique').on(table.projectId, table.key),
    index('project_secrets_project_id_idx').on(table.projectId),
  ]
);

/** Type for a project secret record */
export type ProjectSecret = typeof projectSecrets.$inferSelect;

/** Type for inserting a new project secret */
export type NewProjectSecret = typeof projectSecrets.$inferInsert;
