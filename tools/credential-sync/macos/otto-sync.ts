#!/usr/bin/env npx ts-node
/**
 * Otto Credential Sync - macOS Client
 *
 * A background service that automatically syncs your Claude CLI credentials
 * to the Otto server, keeping your agent runs authenticated.
 *
 * Usage:
 *   npx ts-node otto-sync.ts                    # Interactive mode
 *   npx ts-node otto-sync.ts --login            # Login only
 *   npx ts-node otto-sync.ts --logout           # Logout
 *   npx ts-node otto-sync.ts --status           # Show status
 *   npx ts-node otto-sync.ts --daemon           # Run as background daemon
 *   npx ts-node otto-sync.ts --install-service  # Install as launchd service
 *
 * Environment:
 *   OTTO_SERVER_URL   - Otto API server URL (default: http://localhost:3005)
 *   OTTO_FRONTEND_URL - Otto frontend URL for login (default: http://localhost:5173 in dev)
 *
 * As a launchd service:
 *   launchctl load ~/Library/LaunchAgents/com.otto.credential-sync.plist
 *   launchctl unload ~/Library/LaunchAgents/com.otto.credential-sync.plist
 */

import { CredentialSyncClient, SyncStatus, getDefaultConfigPath } from '../common/sync-core';
import * as readline from 'readline';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Default URLs - In dev mode, frontend is on Vite (5173), API is on Express (3005)
const DEFAULT_SERVER_URL = process.env.OTTO_SERVER_URL || 'http://localhost:3005';
const DEFAULT_FRONTEND_URL = process.env.OTTO_FRONTEND_URL || 'http://localhost:5173';

// Parse command line arguments
const args = process.argv.slice(2);
const isLogin = args.includes('--login');
const isLogout = args.includes('--logout');
const isStatus = args.includes('--status');
const isDaemon = args.includes('--daemon');
const isInstallService = args.includes('--install-service');
const isUninstallService = args.includes('--uninstall-service');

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
 * Generate launchd plist for auto-start on login
 */
function generateLaunchdPlist(): string {
  const scriptPath = path.resolve(__dirname, 'otto-sync.ts');
  const logPath = path.join(os.homedir(), 'Library', 'Logs', 'otto-credential-sync.log');
  const errorLogPath = path.join(os.homedir(), 'Library', 'Logs', 'otto-credential-sync.error.log');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.otto.credential-sync</string>

    <key>ProgramArguments</key>
    <array>
        <string>/usr/local/bin/npx</string>
        <string>ts-node</string>
        <string>${scriptPath}</string>
        <string>--daemon</string>
    </array>

    <key>RunAtLoad</key>
    <true/>

    <key>KeepAlive</key>
    <true/>

    <key>StandardOutPath</key>
    <string>${logPath}</string>

    <key>StandardErrorPath</key>
    <string>${errorLogPath}</string>

    <key>EnvironmentVariables</key>
    <dict>
        <key>OTTO_SERVER_URL</key>
        <string>${DEFAULT_SERVER_URL}</string>
    </dict>
</dict>
</plist>`;
}

/**
 * Install launchd service
 */
function installService(): void {
  const plistDir = path.join(os.homedir(), 'Library', 'LaunchAgents');
  const plistPath = path.join(plistDir, 'com.otto.credential-sync.plist');

  // Ensure directory exists
  if (!fs.existsSync(plistDir)) {
    fs.mkdirSync(plistDir, { recursive: true });
  }

  // Write plist file
  const plistContent = generateLaunchdPlist();
  fs.writeFileSync(plistPath, plistContent);

  console.log('\n✓ Launchd service installed!');
  console.log(`  Plist: ${plistPath}`);
  console.log('\nTo start the service:');
  console.log(`  launchctl load ${plistPath}`);
  console.log('\nTo stop the service:');
  console.log(`  launchctl unload ${plistPath}`);
  console.log('\nTo check logs:');
  console.log('  tail -f ~/Library/Logs/otto-credential-sync.log');
}

/**
 * Uninstall launchd service
 */
function uninstallService(): void {
  const plistPath = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.otto.credential-sync.plist');

  if (fs.existsSync(plistPath)) {
    // Unload first
    try {
      const { execSync } = require('child_process');
      execSync(`launchctl unload "${plistPath}"`, { stdio: 'ignore' });
    } catch {
      // Ignore if already unloaded
    }

    fs.unlinkSync(plistPath);
    console.log('\n✓ Launchd service uninstalled');
  } else {
    console.log('\n⚠ Service not installed');
  }
}

/**
 * Main function
 */
async function main(): Promise<void> {
  console.log('\n🔄 Otto Credential Sync - macOS Client\n');
  console.log(`API Server: ${DEFAULT_SERVER_URL}`);
  console.log(`Frontend:   ${DEFAULT_FRONTEND_URL}`);

  // Handle service management
  if (isInstallService) {
    if (!client.isAuthenticated()) {
      console.log('\n⚠ Please login first before installing the service');
      console.log('  Run: npx ts-node otto-sync.ts --login');
      process.exit(1);
    }
    installService();
    return;
  }

  if (isUninstallService) {
    uninstallService();
    return;
  }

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
      console.log('\nTo install as a background service:');
      console.log('  npx ts-node otto-sync.ts --install-service');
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
