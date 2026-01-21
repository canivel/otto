/**
 * Organization Membership schema
 * Represents the many-to-many relationship between users and organizations with roles
 */

import { pgTable, uuid, timestamp, pgEnum, index, unique } from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';
import { users } from './users.js';

/**
 * Role enum for organization membership roles
 */
export const roleEnum = pgEnum('role', ['owner', 'admin', 'member']);

/**
 * Organization Memberships table
 * Links users to organizations with specific roles
 */
export const orgMemberships = pgTable(
  'org_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roleEnum('role').notNull().default('member'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('org_memberships_org_id_idx').on(table.orgId),
    index('org_memberships_user_id_idx').on(table.userId),
    unique('org_memberships_org_user_unique').on(table.orgId, table.userId),
  ]
);

export type OrgMembership = typeof orgMemberships.$inferSelect;
export type NewOrgMembership = typeof orgMemberships.$inferInsert;
