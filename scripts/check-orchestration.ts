import { getDb } from '../src/db/index.js';
import { projects, projectOrchestration, prds, stories, runs, agents, projectAgents } from '../src/db/schema/index.js';
import { eq, desc, and } from 'drizzle-orm';

async function checkOrchestration() {
  const db = getDb();

  // Get the project
  const allProjects = await db.select().from(projects);
  const project = allProjects[0];

  if (!project) {
    console.log('No projects found');
    process.exit(0);
  }

  console.log('\n=== PROJECT DETAILS ===');
  console.log(`ID: ${project.id}`);
  console.log(`Name: ${project.name}`);
  console.log(`Status: ${project.status}`);
  console.log(`Repo URL: ${project.repoUrl || 'none'}`);
  console.log(`Description: ${project.description?.substring(0, 100)}...`);

  // Get orchestration
  const orch = await db.select().from(projectOrchestration).where(eq(projectOrchestration.projectId, project.id));
  console.log('\n=== ORCHESTRATION CONFIG ===');
  if (orch.length > 0) {
    const o = orch[0];
    console.log(`Mode: ${o.mode}`);
    console.log(`Max Concurrent Agents: ${o.maxConcurrentAgents}`);
    console.log(`Agent Types: ${JSON.stringify(o.agentTypes)}`);
    console.log(`Active Agent IDs: ${JSON.stringify(o.activeAgentIds)}`);
    console.log(`Paused: ${o.isPaused}`);
    console.log(`Auto Assign: ${o.autoAssignAgents}`);
    console.log(`PM Review Required: ${o.requirePmReview}`);
  } else {
    console.log('No orchestration config found!');
  }

  // Get PRDs
  const allPrds = await db.select().from(prds).where(eq(prds.projectId, project.id));
  console.log('\n=== PRDs ===');
  allPrds.forEach(p => console.log(`- ${p.title} | status: ${p.status} | version: ${p.version}`));

  // Get agents assigned to project
  const projAgents = await db.select().from(projectAgents).where(eq(projectAgents.projectId, project.id));
  console.log('\n=== PROJECT AGENTS ===');
  for (const pa of projAgents) {
    const agent = await db.select().from(agents).where(eq(agents.id, pa.agentId));
    if (agent[0]) {
      console.log(`- ${agent[0].name} (${agent[0].type}) | status: ${pa.status}`);
    }
  }

  // Count stories by status
  const allStories = await db.select().from(stories).where(eq(stories.projectId, project.id));
  const statusCounts: Record<string, number> = {};
  allStories.forEach(s => {
    statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
  });
  console.log('\n=== STORY STATUS COUNTS ===');
  Object.entries(statusCounts).forEach(([status, count]) => {
    console.log(`- ${status}: ${count}`);
  });

  // Get open stories that should be worked on
  const openStories = allStories.filter(s => s.status === 'open').slice(0, 5);
  console.log('\n=== NEXT OPEN STORIES ===');
  openStories.forEach(s => {
    console.log(`- US-${s.storyId}: ${s.title?.substring(0, 60)}...`);
    console.log(`  Priority: ${s.priority || 'none'} | Estimate: ${s.estimate || 'none'}`);
  });

  process.exit(0);
}

checkOrchestration().catch(console.error);
