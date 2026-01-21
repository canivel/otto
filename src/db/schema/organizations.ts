/**
 * Organization schema
 * Represents a tenant organization in the multi-tenant system
 */

import { pgTable, uuid, varchar, timestamp, pgEnum, index } from 'drizzle-orm/pg-core';

/**
 * Plan enum for organization subscription tiers
 */
export const planEnum = pgEnum('plan', ['free', 'starter', 'pro', 'enterprise']);

/**
 * Organizations table
 * Supports multi-tenancy with Clerk and Stripe integration
 */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 255 }).notNull().unique(),
    clerkOrgId: varchar('clerk_org_id', { length: 255 }).notNull().unique(),
    stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
    plan: planEnum('plan').notNull().default('free'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('organizations_slug_idx').on(table.slug),
    index('organizations_clerk_org_id_idx').on(table.clerkOrgId),
  ]
);

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
