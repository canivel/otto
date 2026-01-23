/**
 * Web Browse Skill for Otto Cloud
 *
 * Provides sandboxed web browsing capability for agents to research and
 * find information. Features:
 * - URL fetching with JavaScript rendering
 * - Screenshot capture
 * - Text extraction from pages
 * - Sandbox blocking internal network access
 * - 30s per-page timeout
 * - Audit logging of all accessed URLs
 */

import puppeteer, { type Browser, type Page, type LaunchOptions } from "puppeteer";
import { appendFileSync, existsSync, mkdirSync } from "fs";
import { dirname } from "path";

// Private IP ranges that should be blocked
const BLOCKED_IP_PATTERNS = [
  // Private IPv4 ranges
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  // Loopback
  /^127\./,
  /^localhost$/i,
  // Link-local
  /^169\.254\./,
  // Private IPv6
  /^::1$/,
  /^fe80:/i,
  /^fc00:/i,
  /^fd00:/i,
];

// Default configuration
const DEFAULT_TIMEOUT = 30000; // 30 seconds
const DEFAULT_VIEWPORT = { width: 1280, height: 720 };
const DEFAULT_AUDIT_LOG = process.env.WEB_BROWSE_AUDIT_LOG || "/tmp/web-browse-audit.log";

export interface FetchOptions {
  /** Format of output: 'text' | 'html' */
  output?: "text" | "html";
  /** CSS selector to wait for before extracting content */
  waitFor?: string;
  /** Timeout in milliseconds (default: 30000) */
  timeout?: number;
  /** Viewport width and height (e.g., "1920x1080") */
  viewport?: string;
}

export interface ScreenshotOptions {
  /** Output file path */
  output?: string;
  /** Whether to capture full page */
  fullPage?: boolean;
  /** CSS selector to wait for before capturing */
  waitFor?: string;
  /** Timeout in milliseconds (default: 30000) */
  timeout?: number;
  /** Viewport width and height (e.g., "1920x1080") */
  viewport?: string;
}

export interface BrowseResult {
  success: boolean;
  url: string;
  content?: string;
  screenshotPath?: string;
  error?: string;
  timing: {
    startedAt: string;
    completedAt: string;
    durationMs: number;
  };
}

/**
 * Check if a URL points to an internal/private network address
 */
export function isInternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;

    // Check against blocked patterns
    for (const pattern of BLOCKED_IP_PATTERNS) {
      if (pattern.test(hostname)) {
        return true;
      }
    }

    // Block localhost variants
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
      return true;
    }

    // Block .local domains
    if (hostname.endsWith(".local")) {
      return true;
    }

    // Block internal domain patterns
    if (hostname.endsWith(".internal") || hostname.endsWith(".intranet")) {
      return true;
    }

    return false;
  } catch {
    // Invalid URL, block it
    return true;
  }
}

/**
 * Parse viewport string (e.g., "1920x1080") into width and height
 */
function parseViewport(viewport: string): { width: number; height: number } {
  const match = viewport.match(/^(\d+)x(\d+)$/);
  if (!match) {
    throw new Error(`Invalid viewport format: ${viewport}. Use format: WIDTHxHEIGHT (e.g., 1920x1080)`);
  }
  return {
    width: parseInt(match[1], 10),
    height: parseInt(match[2], 10),
  };
}

/**
 * Log URL access for audit purposes
 */
export function logAccess(url: string, action: string, result: "success" | "blocked" | "error", error?: string): void {
  const logEntry = {
    timestamp: new Date().toISOString(),
    url,
    action,
    result,
    error,
  };

  const logPath = DEFAULT_AUDIT_LOG;

  try {
    // Ensure log directory exists
    const logDir = dirname(logPath);
    if (!existsSync(logDir)) {
      mkdirSync(logDir, { recursive: true });
    }

    appendFileSync(logPath, JSON.stringify(logEntry) + "\n");
  } catch (err) {
    // Log to stderr if file logging fails
    console.error("[AUDIT]", JSON.stringify(logEntry));
  }
}

/**
 * Create a browser instance with security settings
 */
async function createBrowser(): Promise<Browser> {
  const launchOptions: LaunchOptions = {
    headless: true,
    args: [
      // Security flags
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      // Network restrictions (some are handled at application level)
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--disable-translate",
      // Performance
      "--disable-gpu",
      "--hide-scrollbars",
      "--mute-audio",
    ],
  };

  // Use system chromium if PUPPETEER_EXECUTABLE_PATH is set
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    launchOptions.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  }

  return puppeteer.launch(launchOptions);
}

/**
 * Set up request interception to block internal URLs
 */
async function setupRequestBlocking(page: Page): Promise<void> {
  await page.setRequestInterception(true);

  page.on("request", (request) => {
    const url = request.url();

    if (isInternalUrl(url)) {
      logAccess(url, "request", "blocked");
      request.abort("accessdenied");
      return;
    }

    request.continue();
  });
}

/**
 * Fetch a URL and return text or HTML content
 */
export async function fetchUrl(url: string, options: FetchOptions = {}): Promise<BrowseResult> {
  const startedAt = new Date();
  const output = options.output || "text";
  const timeout = options.timeout || DEFAULT_TIMEOUT;

  // Validate URL is not internal
  if (isInternalUrl(url)) {
    logAccess(url, "fetch", "blocked", "Internal URL blocked");
    return {
      success: false,
      url,
      error: "Access denied: Cannot access internal network addresses",
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
      },
    };
  }

  let browser: Browser | null = null;

  try {
    browser = await createBrowser();
    const page = await browser.newPage();

    // Set viewport
    const viewport = options.viewport ? parseViewport(options.viewport) : DEFAULT_VIEWPORT;
    await page.setViewport(viewport);

    // Set up request blocking for internal URLs
    await setupRequestBlocking(page);

    // Set timeout
    page.setDefaultTimeout(timeout);
    page.setDefaultNavigationTimeout(timeout);

    logAccess(url, "fetch", "success");

    // Navigate to the URL
    await page.goto(url, {
      waitUntil: "networkidle2",
      timeout,
    });

    // Wait for specific selector if provided
    if (options.waitFor) {
      await page.waitForSelector(options.waitFor, { timeout });
    }

    // Extract content based on output format
    let content: string;
    if (output === "html") {
      content = await page.content();
    } else {
      // Extract text content
      content = await page.evaluate(() => {
        // Remove script and style elements
        const scripts = document.querySelectorAll("script, style, noscript");
        scripts.forEach((el) => el.remove());

        // Get text content
        return document.body?.innerText || "";
      });
    }

    const completedAt = new Date();

    return {
      success: true,
      url,
      content,
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: completedAt.toISOString(),
        durationMs: completedAt.getTime() - startedAt.getTime(),
      },
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logAccess(url, "fetch", "error", error);

    return {
      success: false,
      url,
      error,
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
      },
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

/**
 * Take a screenshot of a URL
 */
export async function screenshotUrl(url: string, options: ScreenshotOptions = {}): Promise<BrowseResult> {
  const startedAt = new Date();
  const timeout = options.timeout || DEFAULT_TIMEOUT;
  const outputPath = options.output || "screenshot.png";

  // Validate URL is not internal
  if (isInternalUrl(url)) {
    logAccess(url, "screenshot", "blocked", "Internal URL blocked");
    return {
      success: false,
      url,
      error: "Access denied: Cannot access internal network addresses",
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
      },
    };
  }

  let browser: Browser | null = null;

  try {
    browser = await createBrowser();
    const page = await browser.newPage();

    // Set viewport
    const viewport = options.viewport ? parseViewport(options.viewport) : DEFAULT_VIEWPORT;
    await page.setViewport(viewport);

    // Set up request blocking for internal URLs
    await setupRequestBlocking(page);

    // Set timeout
    page.setDefaultTimeout(timeout);
    page.setDefaultNavigationTimeout(timeout);

    logAccess(url, "screenshot", "success");

    // Navigate to the URL
    await page.goto(url, {
      waitUntil: "networkidle2",
      timeout,
    });

    // Wait for specific selector if provided
    if (options.waitFor) {
      await page.waitForSelector(options.waitFor, { timeout });
    }

    // Take screenshot
    await page.screenshot({
      path: outputPath,
      fullPage: options.fullPage || false,
    });

    const completedAt = new Date();

    return {
      success: true,
      url,
      screenshotPath: outputPath,
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: completedAt.toISOString(),
        durationMs: completedAt.getTime() - startedAt.getTime(),
      },
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logAccess(url, "screenshot", "error", error);

    return {
      success: false,
      url,
      error,
      timing: {
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
      },
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
