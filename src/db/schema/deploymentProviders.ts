/**
 * Deployment Providers schema
 * Organization-level provider credentials for deploying projects
 */

import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  jsonb,
  unique,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';

/**
 * Deployment provider types enum
 */
export const deploymentProviderTypeEnum = pgEnum('deployment_provider_type', [
  'vercel',
  'railway',
  'supabase',
  'clerk',
  'aws_ecs',
  'aws_lambda',
  'aws_s3_cloudfront',
  'gcp_cloud_run',
  'gcp_firebase',
  'azure_app_service',
  'azure_static_web_apps',
]);

/**
 * Deployment providers table
 * Stores encrypted credentials for cloud deployment providers per organization
 */
export const deploymentProviders = pgTable(
  'deployment_providers',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Organization that owns this provider configuration */
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    /** Provider type (vercel, aws_ecs, etc.) */
    provider: deploymentProviderTypeEnum('provider').notNull(),

    /** User-friendly name for this provider configuration */
    name: varchar('name', { length: 255 }).notNull(),

    /** Encrypted credentials JSON (AES-256-GCM) */
    encryptedCredentials: text('encrypted_credentials').notNull(),

    /** Encryption initialization vector (hex) */
    encryptionIv: varchar('encryption_iv', { length: 32 }).notNull(),

    /** Encryption authentication tag (hex) */
    encryptionTag: varchar('encryption_tag', { length: 32 }).notNull(),

    /** Provider-specific configuration (non-sensitive) */
    config: jsonb('config').notNull().default({}),

    /** Is this the default provider for the org */
    isDefault: boolean('is_default').notNull().default(false),

    /** Creation timestamp */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Last update timestamp */
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [unique().on(table.orgId, table.name)]
);

/**
 * Type for a deployment provider record
 */
export type DeploymentProvider = typeof deploymentProviders.$inferSelect;

/**
 * Type for inserting a new deployment provider
 */
export type NewDeploymentProvider = typeof deploymentProviders.$inferInsert;

/**
 * Provider type string union
 */
export type DeploymentProviderType = (typeof deploymentProviderTypeEnum.enumValues)[number];
