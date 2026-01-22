/**
 * Device codes schema for CLI authentication
 * Implements OAuth 2.0 Device Authorization Grant (RFC 8628)
 */

import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  boolean,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { organizations } from './organizations.js';

/**
 * Device codes table
 * Stores pending device authorization requests for CLI login
 */
export const deviceCodes = pgTable('device_codes', {
  /** Unique identifier */
  id: uuid('id').primaryKey().defaultRandom(),

  /** Device code - sent to CLI, used for polling */
  deviceCode: varchar('device_code', { length: 64 }).notNull().unique(),

  /** User code - displayed to user, entered in browser */
  userCode: varchar('user_code', { length: 16 }).notNull().unique(),

  /** Verification URI for user (full URL including code) */
  verificationUri: varchar('verification_uri', { length: 512 }).notNull(),

  /** User ID (set when user completes authorization) */
  userId: uuid('user_id').references(() => users.id),

  /** Organization ID (set when user completes authorization) */
  orgId: uuid('org_id').references(() => organizations.id),

  /** API key generated for the CLI (set when user completes authorization) */
  apiKey: varchar('api_key', { length: 128 }),

  /** Whether the code has been verified by the user */
  verified: boolean('verified').notNull().default(false),

  /** Expiration time for the device code */
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),

  /** Creation timestamp */
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Type for a device code record
 */
export type DeviceCode = typeof deviceCodes.$inferSelect;

/**
 * Type for inserting a new device code
 */
export type NewDeviceCode = typeof deviceCodes.$inferInsert;
