#!/usr/bin/env npx ts-node
/**
 * Otto Credential Sync - Windows Client
 *
 * A background service that automatically syncs your Claude CLI credentials
 * to the Otto server, keeping your agent runs authenticated.
 *
 * Usage:
 *   npx ts-node otto-sync.ts                    # Interactive mode
 *   npx ts-node otto-sync.ts --login            # Login only
 *   npx ts-node otto-sync.ts --logout           # Logout
 *   npx ts-node otto-sync.ts --status           # Show status
 *   npx ts-node otto-sync.ts --daemon           # Run as daemon (tray app)
 *
 * Environment:
 *   OTTO_SERVER_URL   - Otto API server URL (default: http://localhost:3005)
 *   OTTO_FRONTEND_URL - Otto frontend URL for login (default: http://localhost:5173 in dev)
 */

import { CredentialSyncClient, SyncStatus } from '../common/sync-core';
import * as readline from 'readline';

// Default URLs - In dev mode, frontend is on Vite (5173), API is on Express (3005)
const DEFAULT_SERVER_URL = process.env.OTTO_SERVER_URL || 'http://localhost:3005';
const DEFAULT_FRONTEND_URL = process.env.OTTO_FRONTEND_URL || 'http://localhost:5173';

// Parse command line arguments
const args = process.argv.slice(2);
const isLogin = args.includes('--login');
const isLogout = args.includes('--logout');
const isStatus = args.includes('--status');
const isDaemon = args.includes('--daemon');

// Create client instance
const client = new CredentialSyncClient({
  serverUrl: DEFAULT_SERVER_URL,
  frontendUrl: DEFAULT_FRONTEND_URL,
});

/**
 * Format status for display
 */
function formatStatus(status: SyncStatus): string {
  const lines: string[] = [];

  lines.push('═══════════════════════════════════════════════');
  lines.push('         OTTO CREDENTIAL SYNC STATUS           ');
  lines.push('═══════════════════════════════════════════════');

  const userInfo = client.getUserInfo();
  if (userInfo) {
    lines.push(`  User: ${userInfo.email || 'Unknown'}`);
    lines.push(`  Org:  ${userInfo.orgId}`);
  } else {
    lines.push('  Status: Not logged in');
  }

  lines.push('───────────────────────────────────────────────');

  if (status.credentialsFound) {
    lines.push(`  Claude Credentials: Found`);
    if (status.expiresAt) {
      const expiresIn = Math.round((status.expiresAt.getTime() - Date.now()) / (60 * 1000));
      if (expiresIn > 0) {
        lines.push(`  Expires In: ${expiresIn} minutes`);
      } else {
        lines.push(`  Status: EXPIRED`);
      }
    }
  } else {
    lines.push(`  Claude Credentials: Not found`);
  }

  if (status.lastSyncAt) {
    const ago = Math.round((Date.now() - status.lastSyncAt.getTime()) / 1000);
    lines.push(`  Last Sync: ${ago}s ago (${status.lastSyncSuccess ? 'success' : 'failed'})`);
  }

  if (status.lastError) {
    lines.push(`  Last Error: ${status.lastError}`);
  }

  lines.push('═══════════════════════════════════════════════');

  return lines.join('\n');
}

/**
 * Interactive prompt
 */
async function interactivePrompt(): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('\n[l]ogin | [s]ync now | [q]uit > ', (answer) => {
      rl.close();
      resolve(answer.toLowerCase().trim());
    });
  });
}

/**
 * Main function
 */
async function main(): Promise<void> {
  console.log('\n🔄 Otto Credential Sync - Windows Client\n');
  console.log(`API Server: ${DEFAULT_SERVER_URL}`);
  console.log(`Frontend:   ${DEFAULT_FRONTEND_URL}`);

  // Handle logout
  if (isLogout) {
    client.logout();
    console.log('\n✓ Logged out successfully');
    return;
  }

  // Handle login
  if (isLogin) {
    try {
      await client.login();
      console.log('\n✓ Login successful! You can now run the sync client.');
    } catch (error) {
      console.error('\n✗ Login failed:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
    return;
  }

  // Handle status
  if (isStatus) {
    const status = client.getStatus();
    console.log(formatStatus(status));
    return;
  }

  // Check if authenticated
  if (!client.isAuthenticated()) {
    console.log('\n⚠ Not logged in. Starting login flow...\n');
    try {
      await client.login();
    } catch (error) {
      console.error('\n✗ Login failed:', error instanceof Error ? error.message : error);
      console.log('\nPlease run with --login to authenticate');
      process.exit(1);
    }
  }

  // Set up status change handler
  client.setOnStatusChange((status) => {
    if (!isDaemon) {
      console.clear();
      console.log(formatStatus(status));
    }
  });

  // Set up auth required handler
  client.setOnAuthRequired(() => {
    console.log('\n⚠ Authentication expired. Please run with --login to re-authenticate.');
    if (!isDaemon) {
      process.exit(1);
    }
  });

  // Start the sync client
  console.log('\n▶ Starting credential sync...\n');
  await client.start();

  // In daemon mode, just run forever
  if (isDaemon) {
    console.log('Running in daemon mode. Press Ctrl+C to stop.');

    // Handle graceful shutdown
    process.on('SIGINT', () => {
      console.log('\nShutting down...');
      client.stop();
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      client.stop();
      process.exit(0);
    });

    // Keep alive
    setInterval(() => {}, 1000);
    return;
  }

  // Interactive mode
  console.log(formatStatus(client.getStatus()));
  console.log('\nSync client is running. Press Ctrl+C to stop.\n');

  // Handle Ctrl+C gracefully
  process.on('SIGINT', () => {
    console.log('\n\nShutting down...');
    client.stop();
    process.exit(0);
  });

  // Interactive loop
  while (true) {
    const input = await interactivePrompt();

    switch (input) {
      case 'l':
        try {
          await client.login();
        } catch (error) {
          console.error('Login failed:', error instanceof Error ? error.message : error);
        }
        break;

      case 's':
        console.log('Triggering sync...');
        // Client will sync on next interval
        break;

      case 'q':
        client.stop();
        console.log('\nGoodbye!');
        process.exit(0);

      default:
        console.log('Unknown command. Use [l]ogin, [s]ync, or [q]uit');
    }
  }
}

// Run main
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
