/**
 * Project Agent Service
 * Handles assignment of agents from the org pool to projects
 */

import { eq, and } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projectAgents,
  agents,
  auditLogs,
  type ProjectAgent,
  type NewProjectAgent,
  type AgentRole,
  type Agent,
} from '../db/schema/index.js';
import { getAgentByTypeForOrg, inferAgentTypeFromStory } from './agentService.js';

/**
 * Options for listing project agents
 */
export interface ListProjectAgentsOptions {
  projectId: string;
  includeAgent?: boolean | undefined;
}

/**
 * Project agent with full agent details
 */
export interface ProjectAgentWithDetails extends ProjectAgent {
  agent?: Agent | undefined;
}

/**
 * Data for assigning an agent to a project
 */
export interface AssignAgentData {
  projectId: string;
  agentId: string;
  role?: AgentRole | undefined;
}

/**
 * Data for updating an agent assignment
 */
export interface UpdateAssignmentData {
  role?: AgentRole | undefined;
  isActive?: boolean | undefined;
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
 * Log an audit event for project agent mutations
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
    resourceType: 'project_agent',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Get all agents assigned to a project
 */
export async function getProjectAgents(
  options: ListProjectAgentsOptions
): Promise<ProjectAgentWithDetails[]> {
  const db = getDb();
  const { projectId, includeAgent = true } = options;

  if (includeAgent) {
    // Join with agents table to get full details
    const results = await db
      .select({
        projectAgent: projectAgents,
        agent: agents,
      })
      .from(projectAgents)
      .leftJoin(agents, eq(projectAgents.agentId, agents.id))
      .where(eq(projectAgents.projectId, projectId));

    return results.map((r) => ({
      ...r.projectAgent,
      agent: r.agent ?? undefined,
    }));
  }

  const results = await db
    .select()
    .from(projectAgents)
    .where(eq(projectAgents.projectId, projectId));

  return results;
}

/**
 * Get active agents assigned to a project
 */
export async function getActiveProjectAgents(projectId: string): Promise<ProjectAgentWithDetails[]> {
  const db = getDb();

  const results = await db
    .select({
      projectAgent: projectAgents,
      agent: agents,
    })
    .from(projectAgents)
    .leftJoin(agents, eq(projectAgents.agentId, agents.id))
    .where(and(eq(projectAgents.projectId, projectId), eq(projectAgents.isActive, true)));

  return results.map((r) => ({
    ...r.projectAgent,
    agent: r.agent ?? undefined,
  }));
}

/**
 * Get the PM (Product Manager) agent assigned to a project
 */
export async function getProjectPmAgent(projectId: string): Promise<Agent | null> {
  const db = getDb();

  const results = await db
    .select({
      agent: agents,
    })
    .from(projectAgents)
    .innerJoin(agents, eq(projectAgents.agentId, agents.id))
    .where(
      and(
        eq(projectAgents.projectId, projectId),
        eq(projectAgents.isActive, true),
        eq(agents.type, 'product_manager'),
        eq(agents.status, 'active')
      )
    )
    .limit(1);

  return results[0]?.agent ?? null;
}

/**
 * Get an agent of a specific type assigned to a project
 */
export async function getProjectAgentByType(
  projectId: string,
  agentType: string
): Promise<Agent | null> {
  const db = getDb();

  const results = await db
    .select({
      agent: agents,
    })
    .from(projectAgents)
    .innerJoin(agents, eq(projectAgents.agentId, agents.id))
    .where(
      and(
        eq(projectAgents.projectId, projectId),
        eq(projectAgents.isActive, true),
        eq(agents.type, agentType as Agent['type']),
        eq(agents.status, 'active')
      )
    )
    .limit(1);

  return results[0]?.agent ?? null;
}

/**
 * Check if an agent is assigned to a project
 */
export async function isAgentAssignedToProject(
  projectId: string,
  agentId: string
): Promise<boolean> {
  const db = getDb();

  const result = await db
    .select({ id: projectAgents.id })
    .from(projectAgents)
    .where(and(eq(projectAgents.projectId, projectId), eq(projectAgents.agentId, agentId)))
    .limit(1);

  return result.length > 0;
}

/**
 * Assign an agent to a project
 */
export async function assignAgentToProject(
  data: AssignAgentData,
  context: AuditContext
): Promise<ProjectAgent> {
  const db = getDb();

  // Check if already assigned
  const exists = await isAgentAssignedToProject(data.projectId, data.agentId);
  if (exists) {
    const error = new Error('Agent is already assigned to this project');
    (error as Error & { code: string }).code = 'DUPLICATE_ASSIGNMENT';
    throw error;
  }

  // Verify the agent exists and belongs to the same org
  const agent = await db
    .select()
    .from(agents)
    .where(and(eq(agents.id, data.agentId), eq(agents.orgId, context.orgId)))
    .limit(1);

  if (!agent[0]) {
    const error = new Error('Agent not found or not in your organization');
    (error as Error & { code: string }).code = 'AGENT_NOT_FOUND';
    throw error;
  }

  const newAssignment: NewProjectAgent = {
    projectId: data.projectId,
    agentId: data.agentId,
    role: data.role ?? 'primary',
    isActive: true,
  };

  const inserted = await db.insert(projectAgents).values(newAssignment).returning();

  const assignment = inserted[0];
  if (!assignment) {
    throw new Error('Failed to assign agent to project');
  }

  // Log audit event
  await logAuditEvent(context, 'project_agent.assign', assignment.id, {
    projectId: data.projectId,
    agentId: data.agentId,
    role: data.role,
  });

  return assignment;
}

/**
 * Update an agent assignment
 */
export async function updateAgentAssignment(
  projectId: string,
  agentId: string,
  data: UpdateAssignmentData,
  context: AuditContext
): Promise<ProjectAgent> {
  const db = getDb();

  // Find the existing assignment
  const existing = await db
    .select()
    .from(projectAgents)
    .where(and(eq(projectAgents.projectId, projectId), eq(projectAgents.agentId, agentId)))
    .limit(1);

  if (!existing[0]) {
    const error = new Error('Agent assignment not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Build update object
  const updateValues: Partial<NewProjectAgent> = {};
  if (data.role !== undefined) updateValues.role = data.role;
  if (data.isActive !== undefined) updateValues.isActive = data.isActive;

  const updated = await db
    .update(projectAgents)
    .set(updateValues)
    .where(eq(projectAgents.id, existing[0].id))
    .returning();

  const assignment = updated[0];
  if (!assignment) {
    throw new Error('Failed to update agent assignment');
  }

  // Log audit event
  await logAuditEvent(context, 'project_agent.update', assignment.id, {
    projectId,
    agentId,
    changes: data,
  });

  return assignment;
}

/**
 * Remove an agent from a project
 */
export async function removeAgentFromProject(
  projectId: string,
  agentId: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Find the existing assignment
  const existing = await db
    .select()
    .from(projectAgents)
    .where(and(eq(projectAgents.projectId, projectId), eq(projectAgents.agentId, agentId)))
    .limit(1);

  if (!existing[0]) {
    return false;
  }

  // Log audit event before deletion
  await logAuditEvent(context, 'project_agent.remove', existing[0].id, {
    projectId,
    agentId,
  });

  // Delete the assignment
  await db.delete(projectAgents).where(eq(projectAgents.id, existing[0].id));

  return true;
}

/**
 * Analyze a PRD and auto-assign appropriate agents to a project
 */
export async function analyzeAndAssignAgents(
  projectId: string,
  orgId: string,
  prdContent: string,
  context: AuditContext
): Promise<ProjectAgent[]> {
  const assignedAgents: ProjectAgent[] = [];

  // Always assign a PM if available
  const pmAgent = await getAgentByTypeForOrg(orgId, 'product_manager');
  if (pmAgent) {
    const exists = await isAgentAssignedToProject(projectId, pmAgent.id);
    if (!exists) {
      const assignment = await assignAgentToProject(
        {
          projectId,
          agentId: pmAgent.id,
          role: 'reviewer',
        },
        context
      );
      assignedAgents.push(assignment);
    }
  }

  // Analyze the PRD content to determine what agent types are needed
  const prdLower = prdContent.toLowerCase();
  const neededTypes = new Set<string>();

  // Frontend keywords
  if (/\b(ui|frontend|react|component|css|layout|responsive|page|view)\b/.test(prdLower)) {
    neededTypes.add('frontend_developer');
  }

  // Backend keywords
  if (/\b(api|backend|database|endpoint|server|service|migration|schema)\b/.test(prdLower)) {
    neededTypes.add('backend_developer');
  }

  // DevOps keywords
  if (/\b(ci\/cd|deploy|docker|kubernetes|k8s|pipeline|infrastructure)\b/.test(prdLower)) {
    neededTypes.add('devops_engineer');
  }

  // Security keywords
  if (/\b(security|auth|permission|encrypt|password|rbac|access control)\b/.test(prdLower)) {
    neededTypes.add('security_specialist');
  }

  // QA keywords
  if (/\b(test|qa|quality|coverage|e2e|integration test|unit test)\b/.test(prdLower)) {
    neededTypes.add('qa_engineer');
  }

  // Default to backend if no specific type detected
  if (neededTypes.size === 0) {
    neededTypes.add('backend_developer');
  }

  // Assign agents for each needed type
  for (const type of neededTypes) {
    const agent = await getAgentByTypeForOrg(orgId, type as Agent['type']);
    if (agent) {
      const exists = await isAgentAssignedToProject(projectId, agent.id);
      if (!exists) {
        try {
          const assignment = await assignAgentToProject(
            {
              projectId,
              agentId: agent.id,
              role: 'primary',
            },
            context
          );
          assignedAgents.push(assignment);
        } catch {
          // Skip if already assigned
        }
      }
    }
  }

  return assignedAgents;
}

/**
 * Select the best agent for a story from the project's assigned agents
 */
export async function selectAgentForStoryFromProject(
  projectId: string,
  story: { title: string; description?: string | null }
): Promise<Agent | null> {
  // Get all active agents assigned to the project
  const projectAgentList = await getActiveProjectAgents(projectId);

  if (projectAgentList.length === 0) {
    return null;
  }

  // Infer the recommended type for this story
  const recommendedType = inferAgentTypeFromStory(story);

  // Try to find an assigned agent of the recommended type
  for (const pa of projectAgentList) {
    if (pa.agent && pa.agent.type === recommendedType && pa.agent.status === 'active') {
      return pa.agent;
    }
  }

  // Fall back to backend developer if available
  for (const pa of projectAgentList) {
    if (pa.agent && pa.agent.type === 'backend_developer' && pa.agent.status === 'active') {
      return pa.agent;
    }
  }

  // Return any active agent
  for (const pa of projectAgentList) {
    if (pa.agent && pa.agent.status === 'active') {
      return pa.agent;
    }
  }

  return null;
}
