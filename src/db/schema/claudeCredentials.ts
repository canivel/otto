/**
 * Claude Credentials schema
 * Stores encrypted OAuth credentials for Claude Code CLI per organization
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';
import { users } from './users.js';

/**
 * Claude credentials table
 * Stores encrypted OAuth tokens for Claude Code CLI authentication
 */
export const claudeCredentials = pgTable('claude_credentials', {
  /** Unique identifier */
  id: uuid('id').primaryKey().defaultRandom(),

  /** Organization that owns these credentials */
  orgId: uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' })
    .unique(),

  /** User who created/connected these credentials */
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),

  /** Encrypted credentials JSON (AES-256-GCM) */
  encryptedCredentials: text('encrypted_credentials').notNull(),

  /** Encryption initialization vector (hex) */
  encryptionIv: varchar('encryption_iv', { length: 32 }).notNull(),

  /** Encryption authentication tag (hex) */
  encryptionTag: varchar('encryption_tag', { length: 32 }).notNull(),

  /** OAuth token from claude setup-token (encrypted, stored separately from full credentials) */
  oauthToken: text('oauth_token'),

  /** OAuth token encryption IV */
  oauthTokenIv: varchar('oauth_token_iv', { length: 32 }),

  /** OAuth token encryption tag */
  oauthTokenTag: varchar('oauth_token_tag', { length: 32 }),

  /** Status: active, expired, revoked */
  status: varchar('status', { length: 20 }).notNull().default('active'),

  /** When the OAuth token expires */
  expiresAt: timestamp('expires_at', { withTimezone: true }),

  /** Last time credentials were used to create a K8s secret */
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),

  /** Last time credentials were refreshed */
  lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),

  /** Creation timestamp */
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),

  /** Last update timestamp */
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Type for a claude credentials record
 */
export type ClaudeCredential = typeof claudeCredentials.$inferSelect;

/**
 * Type for inserting new claude credentials
 */
export type NewClaudeCredential = typeof claudeCredentials.$inferInsert;
