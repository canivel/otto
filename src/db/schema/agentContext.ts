/**
 * Agent Context schema
 * Represents organization-specific context that can be injected into agent prompts
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  pgEnum,
  index,
  jsonb,
  unique,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';

/**
 * Context type enum - the category of organizational context
 */
export const contextTypeEnum = pgEnum('context_type', [
  'brand_guidelines',
  'coding_standards',
  'architecture_patterns',
  'security_policies',
  'testing_requirements',
  'documentation_style',
  'deployment_procedures',
  'custom',
]);

/**
 * Agent Context table
 * Stores organization-specific context like brand guidelines, coding standards, etc.
 */
export const agentContext = pgTable(
  'agent_context',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    type: contextTypeEnum('type').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    content: text('content').notNull(), // The actual context content
    metadata: jsonb('metadata'), // Additional metadata like version, author, etc.
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agent_context_org_id_idx').on(table.orgId),
    index('agent_context_type_idx').on(table.type),
    unique('agent_context_org_type_name_unique').on(table.orgId, table.type, table.name),
  ]
);

export type AgentContext = typeof agentContext.$inferSelect;
export type NewAgentContext = typeof agentContext.$inferInsert;
export type ContextType = (typeof contextTypeEnum.enumValues)[number];
