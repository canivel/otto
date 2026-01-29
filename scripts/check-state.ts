import { getDb } from '../src/db/index.js';
import { projects, organizations, users, projectOrchestration, stories, runs, prds } from '../src/db/schema/index.js';
import { eq, desc } from 'drizzle-orm';

async function checkState() {
  const db = getDb();

  // Get orgs
  const orgs = await db.select().from(organizations);
  console.log('\n=== ORGANIZATIONS ===');
  orgs.forEach(o => console.log(`- ${o.name} (${o.id})`));

  // Get users
  const allUsers = await db.select().from(users);
  console.log('\n=== USERS ===');
  allUsers.forEach(u => console.log(`- ${u.name} (${u.id})`));

  // Get projects
  const allProjects = await db.select().from(projects);
  console.log('\n=== PROJECTS ===');
  allProjects.forEach(p => console.log(`- ${p.name} | status: ${p.status} | repoUrl: ${p.repoUrl}`));

  // Get orchestration
  const allOrch = await db.select().from(projectOrchestration);
  console.log('\n=== PROJECT ORCHESTRATION ===');
  allOrch.forEach(o => console.log(`- Project ${o.projectId} | mode: ${o.mode} | concurrent: ${o.maxConcurrentAgents}`));

  // Get stories
  const allStories = await db.select().from(stories).orderBy(desc(stories.createdAt)).limit(10);
  console.log('\n=== RECENT STORIES (top 10) ===');
  allStories.forEach(s => console.log(`- US-${s.storyId}: ${s.title?.substring(0,50)}... | status: ${s.status}`));

  // Get runs
  const allRuns = await db.select().from(runs).orderBy(desc(runs.createdAt)).limit(10);
  console.log('\n=== RECENT RUNS (top 10) ===');
  allRuns.forEach(r => console.log(`- Run ${r.id.substring(0,8)} | status: ${r.status} | agent: ${r.agent}`));

  process.exit(0);
}

checkState().catch(console.error);
