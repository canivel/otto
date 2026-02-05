import 'dotenv/config';
import {
  setProjectSecret,
  getProjectSecret,
  getProjectSecretsMetadata,
  deleteProjectSecret,
  getRequiredSecretsStatus,
  getProjectSecretsForPod,
} from '../src/services/projectSecretsService.js';
import {
  getProjectQuestions,
  getBlockingQuestions,
} from '../src/services/pmQuestionService.js';

const projectId = '00cbce4f-84e0-4dff-99f5-cfeb8f5e4249';

async function main() {
  // Test secrets
  console.log('=== SECRETS METADATA ===');
  const metadata = await getProjectSecretsMetadata(projectId);
  console.log('Secrets count:', metadata.length);
  for (const s of metadata) {
    console.log('  Key:', s.key, '| Required:', s.isRequired, '| Source:', s.source);
  }

  console.log('\n=== SECRET DECRYPTION TEST ===');
  const weatherKey = await getProjectSecret(projectId, 'WEATHER_API_KEY');
  console.log('WEATHER_API_KEY decrypted:', weatherKey ? 'YES (length: ' + weatherKey.length + ')' : 'NOT FOUND');

  console.log('\n=== POD INJECTION MAP ===');
  const podSecrets = await getProjectSecretsForPod(projectId);
  console.log('Pod secrets count:', Object.keys(podSecrets).length);
  for (const [k, v] of Object.entries(podSecrets)) {
    console.log('  ' + k + ':', typeof v === 'string' ? v.slice(0, 20) + '...' : 'undefined');
  }

  console.log('\n=== REQUIRED SECRETS STATUS ===');
  const status = await getRequiredSecretsStatus(projectId);
  console.log('Status:', JSON.stringify(status));

  // Test creating and deleting a temp secret
  console.log('\n=== CREATE TEMP SECRET ===');
  await setProjectSecret(projectId, 'TEST_SECRET', 'test-value-123', 'Temp test secret', false, 'user');
  const tempVal = await getProjectSecret(projectId, 'TEST_SECRET');
  console.log('TEST_SECRET created and decrypted:', tempVal);

  await deleteProjectSecret(projectId, 'TEST_SECRET');
  const deleted = await getProjectSecret(projectId, 'TEST_SECRET');
  console.log('TEST_SECRET after delete:', deleted || 'DELETED OK');

  // Test questions
  console.log('\n=== PM QUESTIONS ===');
  const allQuestions = await getProjectQuestions(projectId);
  console.log('Total questions:', allQuestions.length);
  const byStatus: Record<string, number> = {};
  for (const q of allQuestions) {
    byStatus[q.status] = (byStatus[q.status] || 0) + 1;
  }
  console.log('By status:', JSON.stringify(byStatus));

  const blocking = await getBlockingQuestions(projectId);
  console.log('Blocking unanswered:', blocking.length);

  process.exit(0);
}

main().catch(e => { console.error('Error:', e.message); process.exit(1); });
