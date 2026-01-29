/**
 * Script to create a test project and trigger full orchestration flow
 */
import { getDb } from '../src/db/index.js';
import {
  projects,
  organizations,
  users,
  projectOrchestration,
  prds,
  stories,
  agents,
  projectAgents,
  memberships,
} from '../src/db/schema/index.js';
import { eq, desc } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';

async function createTestProject() {
  const db = getDb();

  // Get existing org and user
  const orgs = await db.select().from(organizations);
  const org = orgs[0];
  if (!org) {
    console.error('No organization found. Please create one first.');
    process.exit(1);
  }

  const allUsers = await db.select().from(users);
  const user = allUsers[0];
  if (!user) {
    console.error('No user found. Please create one first.');
    process.exit(1);
  }

  console.log(`\n=== Using Organization: ${org.name} ===`);
  console.log(`=== Using User: ${user.name} ===\n`);

  // Create a new project
  const projectId = uuidv4();
  const projectName = 'Weather Dashboard App';
  const projectDescription = `A simple weather dashboard application that:
- Fetches weather data from a public API (OpenWeatherMap)
- Displays current weather for a user-selected city
- Shows a 5-day forecast
- Allows users to save favorite cities
- Has a clean, responsive UI

Tech stack: React + TypeScript frontend, Node.js + Express backend, SQLite for favorites storage.`;

  console.log('Creating project...');
  await db.insert(projects).values({
    id: projectId,
    orgId: org.id,
    name: projectName,
    slug: 'weather-dashboard',
    description: projectDescription,
    status: 'active',
    defaultAgent: 'claude',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  console.log(`Project created: ${projectName} (${projectId})`);

  // Create orchestration config
  console.log('Creating orchestration config...');
  await db.insert(projectOrchestration).values({
    id: uuidv4(),
    projectId: projectId,
    mode: 'autonomous',
    maxConcurrentAgents: 2,
    agentTypes: ['product_manager', 'backend_developer', 'frontend_developer', 'devops_engineer'],
    activeAgentIds: [],
    isPaused: false,
    autoAssignAgents: true,
    requirePmReview: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  console.log('Orchestration config created');

  // Get or create agents
  console.log('Setting up agents...');
  const agentTypes = [
    { type: 'product_manager', name: 'PM Agent', description: 'Product Manager agent for PRD and story management' },
    { type: 'backend_developer', name: 'Backend Dev', description: 'Backend development agent' },
    { type: 'frontend_developer', name: 'Frontend Dev', description: 'Frontend development agent' },
    { type: 'devops_engineer', name: 'DevOps', description: 'DevOps and infrastructure agent' },
  ];

  for (const agentDef of agentTypes) {
    // Check if agent exists
    const existing = await db.select().from(agents).where(eq(agents.type, agentDef.type));

    let agentId: string;
    if (existing.length > 0) {
      agentId = existing[0].id;
      console.log(`  Using existing agent: ${agentDef.name}`);
    } else {
      agentId = uuidv4();
      await db.insert(agents).values({
        id: agentId,
        type: agentDef.type,
        name: agentDef.name,
        description: agentDef.description,
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      console.log(`  Created agent: ${agentDef.name}`);
    }

    // Assign agent to project
    const existingAssignment = await db.select().from(projectAgents)
      .where(eq(projectAgents.projectId, projectId));

    const alreadyAssigned = existingAssignment.some(pa => pa.agentId === agentId);
    if (!alreadyAssigned) {
      await db.insert(projectAgents).values({
        id: uuidv4(),
        projectId: projectId,
        agentId: agentId,
        status: 'active',
        assignedAt: new Date(),
      });
      console.log(`  Assigned ${agentDef.name} to project`);
    }
  }

  console.log('\n=== PROJECT CREATED SUCCESSFULLY ===');
  console.log(`Project ID: ${projectId}`);
  console.log(`Project Name: ${projectName}`);
  console.log('\nThe orchestrator should now:');
  console.log('1. Detect this new project has no PRD');
  console.log('2. Generate a PRD using Claude');
  console.log('3. Create stories from the PRD');
  console.log('4. Start assigning agents to stories');
  console.log('5. Create runs for each story');
  console.log('\nWatch the server logs to see the orchestration in action!');

  process.exit(0);
}

createTestProject().catch(console.error);
