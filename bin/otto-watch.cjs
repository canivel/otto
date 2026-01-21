#!/usr/bin/env node
/**
 * Otto Watchdog - Monitors otto build and auto-restarts on hangs
 *
 * Usage:
 *   otto-watch [iterations]     # Run otto build with watchdog
 *   otto-watch 50               # Run 50 iterations with watchdog
 *   otto-watch --timeout 20     # Custom timeout in minutes (default: 15)
 *
 * Features:
 *   - Detects hung Claude process (no log output for X minutes)
 *   - Auto-kills stuck process and restarts
 *   - Tracks total progress across restarts
 *   - Handles rate limits gracefully (waits for reset)
 */

const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

// Configuration
const DEFAULT_TIMEOUT_MINUTES = 15;
const CHECK_INTERVAL_MS = 30000; // Check every 30 seconds
const MAX_RESTARTS = 10; // Max restarts before giving up

// Parse arguments
const args = process.argv.slice(2);
let iterations = 25;
let timeoutMinutes = DEFAULT_TIMEOUT_MINUTES;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--timeout" && args[i + 1]) {
    timeoutMinutes = parseInt(args[i + 1], 10);
    i++;
  } else if (arg === "--help" || arg === "-h") {
    console.log(`otto-watch - Otto with automatic hang detection and restart

Usage:
  otto-watch [iterations]       Run otto build with watchdog
  otto-watch 50                 Run 50 iterations with watchdog
  otto-watch --timeout 20       Custom timeout in minutes (default: 15)

Options:
  --timeout <minutes>   Minutes of no activity before restart (default: 15)
  --help, -h            Show this help message

The watchdog monitors the .otto/activity.log file. If no new entries
appear for the timeout period, it assumes Claude is hung and restarts.
`);
    process.exit(0);
  } else if (/^\d+$/.test(arg)) {
    iterations = parseInt(arg, 10);
  }
}

const cwd = process.cwd();
const activityLogPath = path.join(cwd, ".otto", "activity.log");
const timeoutMs = timeoutMinutes * 60 * 1000;

let restartCount = 0;
let ottoProcess = null;
let lastActivityTime = Date.now();
let lastLogSize = 0;
let checkInterval = null;
let isShuttingDown = false;

/**
 * Get the current size of the activity log
 */
function getLogSize() {
  try {
    const stats = fs.statSync(activityLogPath);
    return stats.size;
  } catch {
    return 0;
  }
}

/**
 * Get the last line of the activity log
 */
function getLastLogLine() {
  try {
    const content = fs.readFileSync(activityLogPath, "utf-8");
    const lines = content.trim().split("\n");
    return lines[lines.length - 1] || "";
  } catch {
    return "";
  }
}

/**
 * Check if a rate limit wait is in progress
 */
function isRateLimitWait() {
  const lastLine = getLastLogLine();
  return lastLine.includes("Rate limit hit") || lastLine.includes("waiting");
}

/**
 * Kill any stuck Claude processes
 */
function killStuckProcesses() {
  if (process.platform === "win32") {
    // Kill claude.exe processes
    spawnSync("taskkill", ["/F", "/IM", "claude.exe"], { stdio: "ignore" });
  } else {
    // Kill claude processes on Unix
    spawnSync("pkill", ["-9", "-f", "claude"], { stdio: "ignore" });
  }
}

/**
 * Start otto build process
 */
function startOtto() {
  console.log(`\n${"═".repeat(60)}`);
  console.log(`  Otto Watchdog - Starting (restart #${restartCount})`);
  console.log(`  Timeout: ${timeoutMinutes} minutes | Iterations: ${iterations}`);
  console.log(`${"═".repeat(60)}\n`);

  lastActivityTime = Date.now();
  lastLogSize = getLogSize();

  // Spawn otto build
  ottoProcess = spawn("otto", ["build", String(iterations)], {
    cwd,
    stdio: "inherit",
    shell: true,
  });

  ottoProcess.on("exit", (code) => {
    if (isShuttingDown) return;

    if (code === 0) {
      console.log("\n✓ Otto completed successfully!");
      cleanup();
      process.exit(0);
    } else {
      console.log(`\nOtto exited with code ${code}`);
      // Check if we should restart
      if (restartCount < MAX_RESTARTS) {
        console.log("Restarting in 5 seconds...");
        setTimeout(() => {
          restartCount++;
          startOtto();
        }, 5000);
      } else {
        console.log(`Max restarts (${MAX_RESTARTS}) reached. Giving up.`);
        cleanup();
        process.exit(1);
      }
    }
  });

  ottoProcess.on("error", (err) => {
    console.error("Failed to start otto:", err.message);
    cleanup();
    process.exit(1);
  });
}

/**
 * Check for hung process
 */
function checkForHang() {
  if (isShuttingDown || !ottoProcess) return;

  const currentLogSize = getLogSize();
  const now = Date.now();

  // If log size changed, activity is happening
  if (currentLogSize !== lastLogSize) {
    lastActivityTime = now;
    lastLogSize = currentLogSize;
    return;
  }

  // If waiting for rate limit, don't consider it hung
  if (isRateLimitWait()) {
    lastActivityTime = now;
    return;
  }

  // Check if we've exceeded the timeout
  const inactiveMs = now - lastActivityTime;
  if (inactiveMs > timeoutMs) {
    const inactiveMinutes = Math.round(inactiveMs / 60000);
    console.log(`\n${"!".repeat(60)}`);
    console.log(`  HANG DETECTED - No activity for ${inactiveMinutes} minutes`);
    console.log(`  Killing stuck processes and restarting...`);
    console.log(`${"!".repeat(60)}\n`);

    // Kill the process tree
    if (ottoProcess) {
      ottoProcess.kill("SIGKILL");
    }
    killStuckProcesses();

    // Wait a moment then restart
    if (restartCount < MAX_RESTARTS) {
      setTimeout(() => {
        restartCount++;
        startOtto();
      }, 3000);
    } else {
      console.log(`Max restarts (${MAX_RESTARTS}) reached. Giving up.`);
      cleanup();
      process.exit(1);
    }
  } else {
    // Show periodic status
    const remainingMs = timeoutMs - inactiveMs;
    const remainingMinutes = Math.round(remainingMs / 60000);
    if (inactiveMs > 60000 && inactiveMs % 60000 < CHECK_INTERVAL_MS) {
      console.log(`  [Watchdog] No activity for ${Math.round(inactiveMs / 60000)}m, restart in ${remainingMinutes}m if no change`);
    }
  }
}

/**
 * Cleanup on exit
 */
function cleanup() {
  isShuttingDown = true;
  if (checkInterval) {
    clearInterval(checkInterval);
    checkInterval = null;
  }
  if (ottoProcess) {
    ottoProcess.kill();
    ottoProcess = null;
  }
}

// Handle graceful shutdown
process.on("SIGINT", () => {
  console.log("\n\nShutting down watchdog...");
  cleanup();
  process.exit(0);
});

process.on("SIGTERM", () => {
  cleanup();
  process.exit(0);
});

// Start the watchdog
console.log(`
╔═══════════════════════════════════════════════════════════════╗
║  Otto Watchdog
║  - Auto-restarts on hang (no activity for ${timeoutMinutes} min)
║  - Max restarts: ${MAX_RESTARTS}
║  - Press Ctrl+C to stop
╚═══════════════════════════════════════════════════════════════╝
`);

// Start checking for hangs
checkInterval = setInterval(checkForHang, CHECK_INTERVAL_MS);

// Start otto
startOtto();
