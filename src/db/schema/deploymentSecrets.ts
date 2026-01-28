/**
 * Deployment Secrets schema
 * Encrypted environment variables per deployment environment
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { deploymentEnvironments } from './deploymentEnvironments.js';

/**
 * Deployment secrets table
 * Stores encrypted environment variables for each deployment environment
 */
export const deploymentSecrets = pgTable(
  'deployment_secrets',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Environment this secret belongs to */
    environmentId: uuid('environment_id')
      .notNull()
      .references(() => deploymentEnvironments.id, { onDelete: 'cascade' }),

    /** Secret key name (e.g., DATABASE_URL, API_KEY) */
    key: varchar('key', { length: 255 }).notNull(),

    /** Encrypted value (AES-256-GCM) */
    encryptedValue: text('encrypted_value').notNull(),

    /** Encryption initialization vector (hex) */
    encryptionIv: varchar('encryption_iv', { length: 32 }).notNull(),

    /** Encryption authentication tag (hex) */
    encryptionTag: varchar('encryption_tag', { length: 32 }).notNull(),

    /** Creation timestamp */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Last update timestamp */
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [unique().on(table.environmentId, table.key)]
);

/**
 * Type for a deployment secret record
 */
export type DeploymentSecret = typeof deploymentSecrets.$inferSelect;

/**
 * Type for inserting a new deployment secret
 */
export type NewDeploymentSecret = typeof deploymentSecrets.$inferInsert;
