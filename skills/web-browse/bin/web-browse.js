#!/usr/bin/env node

/**
 * Web Browse CLI
 *
 * Command-line interface for the web browsing skill.
 *
 * Usage:
 *   web-browse fetch <url> [options]
 *   web-browse screenshot <url> [options]
 */

import { fetchUrl, screenshotUrl } from "../dist/index.js";

function printUsage() {
  console.log(`
web-browse - Web browsing capability for Otto Cloud agents

USAGE:
  web-browse fetch <url> [options]       Fetch URL and extract content
  web-browse screenshot <url> [options]  Capture screenshot of URL

FETCH OPTIONS:
  --output <format>    Output format: text (default) or html
  --wait-for <sel>     Wait for CSS selector before extraction
  --timeout <ms>       Timeout in milliseconds (default: 30000)
  --viewport <WxH>     Viewport size (e.g., 1920x1080)

SCREENSHOT OPTIONS:
  --output <path>      Output file path (default: screenshot.png)
  --full-page          Capture full page instead of viewport
  --wait-for <sel>     Wait for CSS selector before capture
  --timeout <ms>       Timeout in milliseconds (default: 30000)
  --viewport <WxH>     Viewport size (e.g., 1920x1080)

EXAMPLES:
  web-browse fetch "https://example.com" --output text
  web-browse fetch "https://example.com/spa" --wait-for "#app-loaded"
  web-browse screenshot "https://example.com" --output page.png
  web-browse screenshot "https://example.com" --full-page --viewport 1920x1080

SECURITY:
  - Internal network addresses are blocked (10.x.x.x, 172.16-31.x.x, 192.168.x.x, localhost)
  - Maximum 30 second timeout per page
  - All accessed URLs are logged for audit
`);
}

function parseArgs(args) {
  const result = {
    command: null,
    url: null,
    options: {},
  };

  let i = 0;

  // Parse command
  if (args[i] === "fetch" || args[i] === "screenshot") {
    result.command = args[i];
    i++;
  } else if (args[i] === "--help" || args[i] === "-h") {
    printUsage();
    process.exit(0);
  } else {
    return result;
  }

  // Parse URL
  if (args[i] && !args[i].startsWith("-")) {
    result.url = args[i];
    i++;
  }

  // Parse options
  while (i < args.length) {
    const arg = args[i];

    if (arg === "--output" || arg === "-o") {
      result.options.output = args[++i];
    } else if (arg === "--wait-for" || arg === "-w") {
      result.options.waitFor = args[++i];
    } else if (arg === "--timeout" || arg === "-t") {
      result.options.timeout = parseInt(args[++i], 10);
    } else if (arg === "--viewport" || arg === "-v") {
      result.options.viewport = args[++i];
    } else if (arg === "--full-page" || arg === "-f") {
      result.options.fullPage = true;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }

    i++;
  }

  return result;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    printUsage();
    process.exit(1);
  }

  const parsed = parseArgs(args);

  if (!parsed.command) {
    console.error("Error: Unknown command. Use 'fetch' or 'screenshot'.");
    printUsage();
    process.exit(1);
  }

  if (!parsed.url) {
    console.error(`Error: URL is required for '${parsed.command}' command.`);
    process.exit(1);
  }

  try {
    let result;

    if (parsed.command === "fetch") {
      result = await fetchUrl(parsed.url, parsed.options);

      if (result.success) {
        console.log(result.content);
      } else {
        console.error(`Error: ${result.error}`);
        process.exit(1);
      }
    } else if (parsed.command === "screenshot") {
      result = await screenshotUrl(parsed.url, parsed.options);

      if (result.success) {
        console.log(`Screenshot saved to: ${result.screenshotPath}`);
        console.log(`Duration: ${result.timing.durationMs}ms`);
      } else {
        console.error(`Error: ${result.error}`);
        process.exit(1);
      }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
