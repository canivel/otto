import 'dotenv/config';
import { submitBug, getBugReports, getBugReport, triageBug, createStoryFromBug } from '../src/services/bugTriageService.js';

const projectId = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249';
const orgId = '31ef73b0-f772-4341-b47e-d18724189c2e';

async function main() {
  // 1. Submit bug
  console.log('=== SUBMIT BUG ===');
  const bug = await submitBug({
    projectId,
    title: 'Weather data not showing Fahrenheit correctly',
    description: 'When toggling temperature unit to Fahrenheit, the conversion formula seems incorrect. 32C shows as 100F instead of 89.6F.',
    errorLogs: 'TypeError: Cannot read property toFixed of undefined at convertTemp (src/utils/temp.ts:15)',
    reproSteps: '1. Open weather dashboard\n2. Toggle to Fahrenheit\n3. Observe incorrect temperature values',
  });
  console.log('Bug created:', bug.id, '| Status:', bug.status, '| Severity:', bug.severity);

  // 2. List bugs
  console.log('\n=== LIST BUGS ===');
  const bugs = await getBugReports(projectId);
  console.log('Total bugs:', bugs.length);
  for (const b of bugs) {
    console.log('  [' + b.status + ']', b.title, '| Severity:', b.severity);
  }

  // 3. Get single bug
  console.log('\n=== GET BUG DETAILS ===');
  const detail = await getBugReport(bug.id);
  console.log('Title:', detail?.title);
  console.log('Description:', detail?.description?.slice(0, 100));
  console.log('Error logs:', detail?.errorLogs?.slice(0, 80));

  // 4. Triage bug via PM Agent
  console.log('\n=== TRIAGE BUG (PM Agent) ===');
  try {
    const triaged = await triageBug(bug.id, orgId);
    console.log('Status after triage:', triaged.status);
    console.log('Severity:', triaged.severity);
    console.log('Priority:', triaged.priority);
    console.log('PM Analysis:', triaged.pmAnalysis?.slice(0, 300));

    // 5. Create story from bug
    console.log('\n=== CREATE STORY FROM BUG ===');
    const result = await createStoryFromBug(bug.id);
    console.log('Story created:', result.story?.title);
    console.log('Story status:', result.story?.status);
    console.log('Bug updated status:', result.bug?.status);
  } catch (err) {
    console.error('Triage error:', err instanceof Error ? err.message : err);
  }

  process.exit(0);
}

main().catch(e => { console.error('Error:', e.message); process.exit(1); });
