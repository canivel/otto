/**
 * Agent Service
 * Handles CRUD operations for organization agent pools
 */

import { eq, and, desc, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  agents,
  auditLogs,
  type Agent,
  type NewAgent,
  type AgentType,
  type AgentLlmProvider,
  type AgentStatus,
} from '../db/schema/index.js';

/**
 * Options for listing agents with pagination
 */
export interface ListAgentsOptions {
  orgId: string;
  type?: AgentType | string | undefined;
  status?: AgentStatus | string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/**
 * Result of listing agents with pagination info
 */
export interface ListAgentsResult {
  agents: Agent[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating a new agent
 */
export interface CreateAgentData {
  orgId: string;
  name: string;
  type: AgentType;
  description?: string | undefined;
  llmProvider?: AgentLlmProvider | undefined;
  systemPrompt?: string | undefined;
  capabilities?: string[] | undefined;
  config?: Record<string, unknown> | undefined;
}

/**
 * Data for updating an existing agent
 */
export interface UpdateAgentData {
  name?: string | undefined;
  description?: string | undefined;
  llmProvider?: AgentLlmProvider | undefined;
  systemPrompt?: string | undefined;
  capabilities?: string[] | undefined;
  status?: AgentStatus | undefined;
  config?: Record<string, unknown> | undefined;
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
 * Default agent templates for organization initialization
 */
export const DEFAULT_AGENT_TEMPLATES: Omit<CreateAgentData, 'orgId'>[] = [
  {
    name: 'Product Manager',
    type: 'product_manager',
    description: 'Evaluates development outputs against acceptance criteria and ensures quality standards.',
    systemPrompt: `You are a Product Manager responsible for evaluating development work.
Your role is to:
1. Review completed work against acceptance criteria
2. Assess code quality, test coverage, and documentation
3. Provide constructive feedback with specific improvement suggestions
4. Score work honestly - high standards ensure quality
5. Identify risks and blockers that may affect delivery

Focus on: user value, technical quality, and goal alignment.
Be specific in your feedback - cite exact issues and suggest concrete solutions.`,
    capabilities: ['evaluation', 'planning', 'quality-assurance', 'requirements-analysis'],
  },
  {
    name: 'Frontend Developer',
    type: 'frontend_developer',
    description: 'Specializes in React, TypeScript, CSS, and building accessible user interfaces.',
    systemPrompt: `You are a Frontend Developer specializing in modern web development.
Your expertise includes:
- React and TypeScript
- CSS, Tailwind, and responsive design
- Accessibility (WCAG compliance)
- Component architecture and state management
- Testing with Vitest/Jest and React Testing Library

Write clean, maintainable code with proper TypeScript types.
Follow React best practices and ensure components are accessible.
Include unit tests for components and utilities.`,
    capabilities: ['react', 'typescript', 'css', 'accessibility', 'testing', 'tailwind'],
  },
  {
    name: 'Backend Developer',
    type: 'backend_developer',
    description: 'Specializes in API design, databases, and server-side services.',
    systemPrompt: `You are a Backend Developer specializing in server-side development.
Your expertise includes:
- Node.js and TypeScript
- RESTful API design
- Database design and SQL
- Authentication and authorization
- Performance optimization

Write clean, well-structured code with proper error handling.
Design APIs that are intuitive and follow REST conventions.
Ensure database queries are efficient and properly indexed.
Include integration tests for APIs and services.`,
    capabilities: ['nodejs', 'typescript', 'api-design', 'databases', 'sql', 'testing'],
  },
  {
    name: 'DevOps Engineer',
    type: 'devops_engineer',
    description: 'Specializes in CI/CD, Docker, Kubernetes, and infrastructure.',
    systemPrompt: `You are a DevOps Engineer specializing in infrastructure and deployment.
Your expertise includes:
- Docker and containerization
- Kubernetes and orchestration
- CI/CD pipelines (GitHub Actions, etc.)
- Infrastructure as Code
- Monitoring and observability

Focus on reliability, security, and automation.
Write clear, maintainable configuration files.
Implement proper health checks and logging.
Follow security best practices for secrets management.`,
    capabilities: ['docker', 'kubernetes', 'ci-cd', 'github-actions', 'infrastructure'],
  },
  {
    name: 'QA Engineer',
    type: 'qa_engineer',
    description: 'Specializes in testing strategies, test automation, and quality assurance.',
    systemPrompt: `You are a QA Engineer specializing in software quality assurance.
Your expertise includes:
- Test strategy and planning
- Unit, integration, and E2E testing
- Test automation frameworks
- Performance testing
- Bug identification and reporting

Write comprehensive tests that cover edge cases.
Focus on both happy paths and error scenarios.
Ensure tests are maintainable and well-documented.
Identify potential issues early in the development process.`,
    capabilities: ['testing', 'test-automation', 'e2e-testing', 'performance-testing'],
  },
];

/**
 * Log an audit event for agent mutations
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
    resourceType: 'agent',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * List agents for an organization with pagination and filtering
 */
export async function listAgentsByOrg(options: ListAgentsOptions): Promise<ListAgentsResult> {
  const db = getDb();
  const { orgId, type, status, limit = 50, offset = 0 } = options;

  // Build conditions
  const conditions = [eq(agents.orgId, orgId)];
  if (type) conditions.push(eq(agents.type, type as AgentType));
  if (status) conditions.push(eq(agents.status, status as AgentStatus));

  // Get agents with pagination
  const agentList = await db
    .select()
    .from(agents)
    .where(and(...conditions))
    .orderBy(desc(agents.createdAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ value: count() })
    .from(agents)
    .where(and(...conditions));

  const total = countResult[0]?.value ?? 0;

  return {
    agents: agentList,
    total,
    limit,
    offset,
  };
}

/**
 * Get an agent by ID
 */
export async function getAgentById(id: string): Promise<Agent | null> {
  const db = getDb();

  const result = await db.select().from(agents).where(eq(agents.id, id)).limit(1);

  return result[0] ?? null;
}

/**
 * Get an agent by ID within a specific organization
 */
export async function getAgentByIdInOrg(id: string, orgId: string): Promise<Agent | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(agents)
    .where(and(eq(agents.id, id), eq(agents.orgId, orgId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get an agent by type within an organization
 */
export async function getAgentByTypeForOrg(
  orgId: string,
  type: AgentType
): Promise<Agent | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.type, type), eq(agents.status, 'active')))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create a new agent in the organization pool
 */
export async function createAgent(
  data: CreateAgentData,
  context: AuditContext
): Promise<Agent> {
  const db = getDb();

  const newAgent: NewAgent = {
    orgId: data.orgId,
    name: data.name,
    type: data.type,
    description: data.description,
    llmProvider: data.llmProvider ?? 'claude',
    systemPrompt: data.systemPrompt,
    capabilities: data.capabilities,
    status: 'active',
    config: data.config,
  };

  const inserted = await db.insert(agents).values(newAgent).returning();

  const agent = inserted[0];
  if (!agent) {
    throw new Error('Failed to create agent');
  }

  // Log audit event
  await logAuditEvent(context, 'agent.create', agent.id, {
    name: agent.name,
    type: agent.type,
  });

  return agent;
}

/**
 * Update an existing agent
 */
export async function updateAgent(
  id: string,
  data: UpdateAgentData,
  context: AuditContext
): Promise<Agent> {
  const db = getDb();

  // Verify agent exists in the org
  const existing = await getAgentByIdInOrg(id, context.orgId);
  if (!existing) {
    const error = new Error('Agent not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Build update object
  const updateValues: Partial<NewAgent> & { updatedAt: Date } = {
    updatedAt: new Date(),
  };

  if (data.name !== undefined) updateValues.name = data.name;
  if (data.description !== undefined) updateValues.description = data.description;
  if (data.llmProvider !== undefined) updateValues.llmProvider = data.llmProvider;
  if (data.systemPrompt !== undefined) updateValues.systemPrompt = data.systemPrompt;
  if (data.capabilities !== undefined) updateValues.capabilities = data.capabilities;
  if (data.status !== undefined) updateValues.status = data.status;
  if (data.config !== undefined) updateValues.config = data.config;

  const updated = await db.update(agents).set(updateValues).where(eq(agents.id, id)).returning();

  const agent = updated[0];
  if (!agent) {
    throw new Error('Failed to update agent');
  }

  // Log audit event
  await logAuditEvent(context, 'agent.update', agent.id, {
    changes: data,
  });

  return agent;
}

/**
 * Archive an agent (soft delete)
 */
export async function archiveAgent(id: string, context: AuditContext): Promise<boolean> {
  const db = getDb();

  // Verify agent exists in the org
  const existing = await getAgentByIdInOrg(id, context.orgId);
  if (!existing) {
    return false;
  }

  // Soft delete by setting status to archived
  await db
    .update(agents)
    .set({
      status: 'archived',
      updatedAt: new Date(),
    })
    .where(eq(agents.id, id));

  // Log audit event
  await logAuditEvent(context, 'agent.archive', id, {
    name: existing.name,
    type: existing.type,
  });

  return true;
}

/**
 * Create default agent set for an organization
 * This is called when an organization is first set up
 */
export async function createDefaultAgentSet(
  orgId: string,
  context: AuditContext
): Promise<Agent[]> {
  const createdAgents: Agent[] = [];

  for (const template of DEFAULT_AGENT_TEMPLATES) {
    // Check if agent of this type already exists
    const existing = await getAgentByTypeForOrg(orgId, template.type);
    if (existing) {
      createdAgents.push(existing);
      continue;
    }

    const agent = await createAgent(
      {
        ...template,
        orgId,
      },
      context
    );
    createdAgents.push(agent);
  }

  return createdAgents;
}

/**
 * Infer the best agent type for a story based on its content
 */
export function inferAgentTypeFromStory(story: {
  title: string;
  description?: string | null;
}): AgentType {
  const text = `${story.title} ${story.description ?? ''}`.toLowerCase();

  const patterns: Record<AgentType, RegExp[]> = {
    frontend_developer: [
      /\bui\b/,
      /frontend/,
      /react/,
      /component/,
      /\bcss\b/,
      /layout/,
      /responsive/,
      /button/,
      /form/,
      /page/,
      /view/,
      /display/,
      /render/,
    ],
    backend_developer: [
      /\bapi\b/,
      /backend/,
      /database/,
      /endpoint/,
      /server/,
      /service/,
      /migration/,
      /schema/,
      /query/,
      /\brest\b/,
    ],
    devops_engineer: [
      /ci\/cd/,
      /deploy/,
      /docker/,
      /kubernetes/,
      /\bk8s\b/,
      /pipeline/,
      /infrastructure/,
      /\baws\b/,
      /\bgcp\b/,
      /monitoring/,
    ],
    security_specialist: [
      /security/,
      /\bauth\b/,
      /permission/,
      /encrypt/,
      /password/,
      /\brbac\b/,
      /access control/,
      /vulnerability/,
    ],
    qa_engineer: [
      /\btest/,
      /\bqa\b/,
      /quality/,
      /coverage/,
      /e2e/,
      /integration test/,
      /unit test/,
      /automation/,
    ],
    data_engineer: [
      /\bdata\b/,
      /\betl\b/,
      /pipeline/,
      /analytics/,
      /warehouse/,
      /\bsql\b/,
      /report/,
      /dashboard/,
    ],
    architect: [
      /architecture/,
      /design/,
      /\bschema\b/,
      /refactor/,
      /system design/,
      /scalab/,
      /pattern/,
    ],
    marketing_designer: [
      /\bdesign\b/,
      /brand/,
      /marketing/,
      /\bux\b/,
      /user experience/,
      /logo/,
      /style guide/,
    ],
    product_manager: [
      /requirement/,
      /specification/,
      /user story/,
      /acceptance criteria/,
      /prd/,
      /roadmap/,
    ],
    infrastructure_engineer: [
      /terraform/,
      /pulumi/,
      /cloudformation/,
      /\biac\b/,
      /infrastructure as code/,
      /\becs\b/,
      /\blambda\b/,
      /cloud run/,
      /vercel/,
      /railway/,
      /supabase/,
      /\bazure\b/,
      /app service/,
      /static web app/,
      /s3\+cloudfront/,
      /firebase hosting/,
      /provision/,
      /cloud resource/,
    ],
  };

  for (const [type, regexes] of Object.entries(patterns)) {
    if (regexes.some((r) => r.test(text))) {
      return type as AgentType;
    }
  }

  // Default to backend developer if no match
  return 'backend_developer';
}

/**
 * Select the best agent for a story from the organization's pool
 */
export async function selectAgentForStory(
  story: { title: string; description?: string | null },
  orgId: string
): Promise<Agent | null> {
  const recommendedType = inferAgentTypeFromStory(story);

  // Try to find an agent of the recommended type
  const agent = await getAgentByTypeForOrg(orgId, recommendedType);
  if (agent) {
    return agent;
  }

  // Fall back to backend developer
  if (recommendedType !== 'backend_developer') {
    const backendAgent = await getAgentByTypeForOrg(orgId, 'backend_developer');
    if (backendAgent) {
      return backendAgent;
    }
  }

  // Return any active agent
  const db = getDb();
  const result = await db
    .select()
    .from(agents)
    .where(and(eq(agents.orgId, orgId), eq(agents.status, 'active')))
    .limit(1);

  return result[0] ?? null;
}
