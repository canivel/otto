/**
 * Agent Context Service
 * Handles CRUD operations for organization-specific context
 * that gets injected into agent prompts
 */

import { eq, and, desc, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  agentContext,
  auditLogs,
  type AgentContext,
  type NewAgentContext,
  type ContextType,
  type Agent,
} from '../db/schema/index.js';

/**
 * Options for listing context with pagination
 */
export interface ListContextOptions {
  orgId: string;
  type?: ContextType | string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/**
 * Result of listing context with pagination info
 */
export interface ListContextResult {
  contexts: AgentContext[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating new context
 */
export interface CreateContextData {
  orgId: string;
  type: ContextType;
  name: string;
  content: string;
  metadata?: Record<string, unknown> | undefined;
}

/**
 * Data for updating existing context
 */
export interface UpdateContextData {
  name?: string | undefined;
  content?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string | undefined;
}

/**
 * Context type to agent type mapping
 * Defines which context types are relevant to which agent types
 */
const CONTEXT_RELEVANCE: Record<ContextType, string[]> = {
  brand_guidelines: ['frontend_developer', 'marketing_designer', 'product_manager'],
  coding_standards: [
    'frontend_developer',
    'backend_developer',
    'devops_engineer',
    'qa_engineer',
    'data_engineer',
    'architect',
  ],
  architecture_patterns: ['backend_developer', 'frontend_developer', 'architect', 'devops_engineer'],
  security_policies: ['backend_developer', 'security_specialist', 'devops_engineer'],
  testing_requirements: ['qa_engineer', 'frontend_developer', 'backend_developer'],
  documentation_style: [
    'product_manager',
    'frontend_developer',
    'backend_developer',
    'architect',
  ],
  deployment_procedures: ['devops_engineer', 'backend_developer'],
  custom: [], // Custom context is returned for all agent types
};

/**
 * Log an audit event for context mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'agent_context',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * List context for an organization with pagination and filtering
 */
export async function listContextByOrg(options: ListContextOptions): Promise<ListContextResult> {
  const db = getDb();
  const { orgId, type, limit = 50, offset = 0 } = options;

  // Build conditions
  const conditions = [eq(agentContext.orgId, orgId)];
  if (type) conditions.push(eq(agentContext.type, type as ContextType));

  // Get contexts with pagination
  const contextList = await db
    .select()
    .from(agentContext)
    .where(and(...conditions))
    .orderBy(desc(agentContext.createdAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ value: count() })
    .from(agentContext)
    .where(and(...conditions));

  const total = countResult[0]?.value ?? 0;

  return {
    contexts: contextList,
    total,
    limit,
    offset,
  };
}

/**
 * Get context by ID
 */
export async function getContextById(id: string): Promise<AgentContext | null> {
  const db = getDb();

  const result = await db.select().from(agentContext).where(eq(agentContext.id, id)).limit(1);

  return result[0] ?? null;
}

/**
 * Get context by ID within a specific organization
 */
export async function getContextByIdInOrg(id: string, orgId: string): Promise<AgentContext | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(agentContext)
    .where(and(eq(agentContext.id, id), eq(agentContext.orgId, orgId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create new context
 */
export async function createContext(
  data: CreateContextData,
  auditCtx: AuditContext
): Promise<AgentContext> {
  const db = getDb();

  const newContext: NewAgentContext = {
    orgId: data.orgId,
    type: data.type,
    name: data.name,
    content: data.content,
    metadata: data.metadata,
  };

  const inserted = await db.insert(agentContext).values(newContext).returning();

  const context = inserted[0];
  if (!context) {
    throw new Error('Failed to create context');
  }

  // Log audit event
  await logAuditEvent(auditCtx, 'agent_context.create', context.id, {
    name: context.name,
    type: context.type,
  });

  return context;
}

/**
 * Update existing context
 */
export async function updateContext(
  id: string,
  data: UpdateContextData,
  auditCtx: AuditContext
): Promise<AgentContext> {
  const db = getDb();

  // Verify context exists in the org
  const existing = await getContextByIdInOrg(id, auditCtx.orgId);
  if (!existing) {
    const error = new Error('Context not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Build update object
  const updateValues: Partial<NewAgentContext> & { updatedAt: Date } = {
    updatedAt: new Date(),
  };

  if (data.name !== undefined) updateValues.name = data.name;
  if (data.content !== undefined) updateValues.content = data.content;
  if (data.metadata !== undefined) updateValues.metadata = data.metadata;

  const updated = await db
    .update(agentContext)
    .set(updateValues)
    .where(eq(agentContext.id, id))
    .returning();

  const context = updated[0];
  if (!context) {
    throw new Error('Failed to update context');
  }

  // Log audit event
  await logAuditEvent(auditCtx, 'agent_context.update', context.id, {
    changes: data,
  });

  return context;
}

/**
 * Delete context
 */
export async function deleteContext(id: string, auditCtx: AuditContext): Promise<boolean> {
  const db = getDb();

  // Verify context exists in the org
  const existing = await getContextByIdInOrg(id, auditCtx.orgId);
  if (!existing) {
    return false;
  }

  // Log audit event before deletion
  await logAuditEvent(auditCtx, 'agent_context.delete', id, {
    name: existing.name,
    type: existing.type,
  });

  // Delete the context
  await db.delete(agentContext).where(eq(agentContext.id, id));

  return true;
}

/**
 * Get all relevant context for an agent based on its type
 */
export async function getContextForAgent(
  agent: Agent,
  orgId: string
): Promise<AgentContext[]> {
  const db = getDb();

  // Get all context for the organization
  const allContext = await db
    .select()
    .from(agentContext)
    .where(eq(agentContext.orgId, orgId))
    .orderBy(agentContext.type);

  // Filter to relevant context types for this agent
  const relevantContext = allContext.filter((ctx) => {
    // Custom context is always included
    if (ctx.type === 'custom') return true;

    // Check if this context type is relevant for the agent's type
    const relevantAgentTypes = CONTEXT_RELEVANCE[ctx.type];
    return relevantAgentTypes.includes(agent.type);
  });

  return relevantContext;
}

/**
 * Build a complete system prompt for an agent including org context
 */
export async function buildAgentSystemPrompt(agent: Agent, orgId: string): Promise<string> {
  // Get relevant context for this agent
  const contexts = await getContextForAgent(agent, orgId);

  // Start with the agent's base system prompt
  const parts: string[] = [];

  if (agent.systemPrompt) {
    parts.push(`# Agent Role\n${agent.systemPrompt}`);
  }

  if (agent.capabilities && agent.capabilities.length > 0) {
    parts.push(`\n# Capabilities\nYou have expertise in: ${agent.capabilities.join(', ')}`);
  }

  // Add organization context sections
  if (contexts.length > 0) {
    parts.push('\n# Organization Context');

    for (const ctx of contexts) {
      const typeName = ctx.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      parts.push(`\n## ${typeName}: ${ctx.name}\n${ctx.content}`);
    }
  }

  return parts.join('\n');
}

/**
 * Default context templates that can be created for organizations
 */
export const DEFAULT_CONTEXT_TEMPLATES: Omit<CreateContextData, 'orgId'>[] = [
  {
    type: 'coding_standards',
    name: 'General Coding Standards',
    content: `Follow these coding standards:
- Use meaningful variable and function names
- Write self-documenting code with clear intent
- Keep functions small and focused (< 50 lines)
- Use TypeScript with strict type checking
- Follow the DRY principle - avoid code duplication
- Write unit tests for new functionality
- Handle errors gracefully with proper error messages
- Add comments only when the code intent isn't obvious`,
    metadata: { version: '1.0', category: 'general' },
  },
  {
    type: 'testing_requirements',
    name: 'Testing Standards',
    content: `Testing requirements:
- All new features must have unit tests
- Aim for >80% code coverage
- Write integration tests for API endpoints
- Test both happy paths and error cases
- Use descriptive test names that explain the scenario
- Mock external dependencies
- Ensure tests are deterministic (no flaky tests)`,
    metadata: { version: '1.0', category: 'quality' },
  },
  {
    type: 'documentation_style',
    name: 'Documentation Guidelines',
    content: `Documentation guidelines:
- Add JSDoc comments to public functions and classes
- Include @param and @returns documentation
- Keep README files up to date
- Document breaking changes in CHANGELOG
- Use clear, concise language
- Include code examples where helpful`,
    metadata: { version: '1.0', category: 'documentation' },
  },
];

/**
 * Create default context for an organization
 */
export async function createDefaultContextSet(
  orgId: string,
  auditCtx: AuditContext
): Promise<AgentContext[]> {
  const createdContexts: AgentContext[] = [];

  for (const template of DEFAULT_CONTEXT_TEMPLATES) {
    try {
      const context = await createContext(
        {
          ...template,
          orgId,
        },
        auditCtx
      );
      createdContexts.push(context);
    } catch (error) {
      // Skip if context already exists (unique constraint violation)
      const err = error as Error & { code?: string };
      if (err.code !== '23505') {
        // Not a unique violation
        throw error;
      }
    }
  }

  return createdContexts;
}
