/**
 * Debug Claude credentials
 */
import { getDb } from '../src/db/index.js';
import { claudeCredentials } from '../src/db/schema/index.js';

async function debugCredentials() {
  const db = getDb();

  const allCreds = await db.select().from(claudeCredentials);

  console.log('\n=== CREDENTIALS DEBUG ===\n');

  for (const cred of allCreds) {
    console.log(`Org ID: ${cred.orgId}`);
    console.log(`Status: ${cred.status}`);
    console.log(`Expires At (DB): ${cred.expiresAt}`);
    console.log(`Expires At (timestamp): ${cred.expiresAt?.getTime()}`);
    console.log(`Now: ${new Date()}`);
    console.log(`Now (timestamp): ${Date.now()}`);

    if (cred.expiresAt) {
      const now = new Date();
      const bufferMs = 5 * 60 * 1000;
      const expiresMs = cred.expiresAt.getTime();
      const nowMs = now.getTime();

      console.log(`\nExpiration check:`);
      console.log(`  expiresAt - buffer: ${expiresMs - bufferMs}`);
      console.log(`  now: ${nowMs}`);
      console.log(`  Is expired: ${expiresMs - bufferMs < nowMs}`);

      if (expiresMs - bufferMs < nowMs) {
        console.log(`\n  ⚠️ Credentials are EXPIRED!`);
        const expiredAgo = new Date(nowMs - expiresMs);
        console.log(`  Expired: ${Math.floor((nowMs - expiresMs) / (1000 * 60 * 60 * 24))} days ago`);
      } else {
        const validFor = expiresMs - nowMs;
        console.log(`\n  ✓ Credentials are VALID`);
        console.log(`  Valid for: ${Math.floor(validFor / (1000 * 60 * 60 * 24))} days`);
      }
    } else {
      console.log(`\nNo expiration set - credentials are valid`);
    }
  }

  process.exit(0);
}

debugCredentials().catch(console.error);
