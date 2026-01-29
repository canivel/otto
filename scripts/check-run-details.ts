import { getDb } from '../src/db/index.js';
import { runs, stories } from '../src/db/schema/index.js';
import { eq, desc } from 'drizzle-orm';

async function checkRuns() {
  const db = getDb();

  // Get recent failed runs with details
  const recentRuns = await db.select().from(runs).orderBy(desc(runs.createdAt)).limit(5);

  console.log('\n=== RECENT RUNS DETAILS ===\n');

  for (const r of recentRuns) {
    console.log(`Run ID: ${r.id}`);
    console.log(`Status: ${r.status}`);
    console.log(`Agent: ${r.agent}`);
    console.log(`Created: ${r.createdAt}`);
    console.log(`Started: ${r.startedAt}`);
    console.log(`Completed: ${r.completedAt}`);
    console.log(`Error: ${r.error || 'none'}`);
    console.log(`Logs preview: ${r.logs?.substring(0, 500) || 'no logs'}`);
    console.log('---\n');
  }

  process.exit(0);
}

checkRuns().catch(console.error);
