/**
 * AuditLog schema
 * Tracks all user actions for SOC 2 compliance
 */

import { pgTable, uuid, varchar, text, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';
import { users } from './users.js';

/**
 * AuditLogs table
 * Records all write operations and significant actions for compliance
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }), // Nullable for system actions
    action: varchar('action', { length: 255 }).notNull(), // e.g., 'project.create', 'run.start', 'user.invite'
    resourceType: varchar('resource_type', { length: 100 }).notNull(), // e.g., 'project', 'run', 'user'
    resourceId: text('resource_id'), // The ID of the affected resource (nullable for actions without specific resource)
    metadata: jsonb('metadata'), // Additional context about the action
    ipAddress: varchar('ip_address', { length: 45 }), // IPv4 or IPv6 address
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_org_id_created_at_idx').on(table.orgId, table.createdAt),
    index('audit_logs_resource_type_resource_id_idx').on(table.resourceType, table.resourceId),
    index('audit_logs_user_id_idx').on(table.userId),
  ]
);

export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
