/**
 * CLI runs commands
 * Start and monitor agent runs from the terminal
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { isAuthenticated, getOrgId, setOrgId } from '../utils/auth.js';
import { get, post, getEffectiveApiUrl } from '../utils/api.js';
import { formatTable, formatStatus, formatRelativeTime } from '../utils/table.js';
import { getLinkedProjectId, loadLocalProjectConfig } from '../utils/project.js';
import { select } from '@inquirer/prompts';

/**
 * Run data from API
 */
interface Run {
  id: string;
  projectId: string;
  storyId?: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'cancelled';
  agent: 'claude' | 'openai';
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  tokensUsed?: number;
  cost?: string;
  commitSha?: string;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

/**
 * Runs list response
 */
interface RunsListResponse {
  runs: Run[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

/**
 * Single run response
 */
interface RunResponse {
  run: Run;
}

/**
 * Log entry from API or WebSocket
 */
interface LogEntry {
  id: string;
  timestamp: string;
  type: 'stdout' | 'stderr' | 'system';
  content: string;
}

/**
 * Logs response from API
 */
interface LogsResponse {
  logs: LogEntry[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

/**
 * Project data from API
 */
interface Project {
  id: string;
  name: string;
  slug: string;
}

/**
 * Projects list response
 */
interface ProjectsListResponse {
  projects: Project[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

/**
 * Organizations list response
 */
interface OrganizationsResponse {
  organizations: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
}

/**
 * WebSocket message types
 */
interface WSLogMessage {
  type: 'run.log';
  runId: string;
  logs: LogEntry[];
}

interface WSErrorMessage {
  type: 'error';
  error: string;
  runId?: string;
}

interface WSSubscribedMessage {
  type: 'subscribed' | 'unsubscribed';
  runId: string;
}

type WSMessage = WSLogMessage | WSErrorMessage | WSSubscribedMessage;

/**
 * Check authentication and prompt for login if not authenticated
 */
function requireAuth(): boolean {
  if (!isAuthenticated()) {
    console.log(chalk.red('You are not logged in.'));
    console.log();
    console.log('Please log in first:');
    console.log(chalk.cyan('  otto-cloud login'));
    return false;
  }
  return true;
}

/**
 * Check if org is selected and prompt for selection if not
 */
async function ensureOrgSelected(): Promise<boolean> {
  let orgId = getOrgId();

  if (!orgId) {
    const result = await get<OrganizationsResponse>('/api/orgs');

    if (!result.ok) {
      if (result.status === 401) {
        console.log(chalk.red('Your session has expired. Please log in again.'));
        console.log(chalk.cyan('  otto-cloud login'));
        return false;
      }
      console.log(chalk.red('Failed to fetch organizations.'));
      console.log(chalk.gray(result.error.message));
      return false;
    }

    const orgs = result.data.organizations;

    if (orgs.length === 0) {
      console.log(chalk.yellow('You are not a member of any organizations.'));
      console.log(chalk.gray('Please create or join an organization in the Otto Cloud web app.'));
      return false;
    }

    if (orgs.length === 1) {
      orgId = orgs[0].id;
      setOrgId(orgId);
      console.log(chalk.gray(`Using organization: ${orgs[0].name}`));
    } else {
      const selectedOrg = await select({
        message: 'Select an organization:',
        choices: orgs.map((org) => ({
          name: `${org.name} (${org.slug})`,
          value: org.id,
        })),
      });

      orgId = selectedOrg;
      setOrgId(orgId);

      const org = orgs.find((o) => o.id === orgId);
      console.log(chalk.gray(`Using organization: ${org?.name ?? orgId}`));
    }
  }

  return true;
}

/**
 * Get project ID from options, linked project, or prompt
 */
async function getProjectId(providedId?: string): Promise<string | null> {
  // Use provided ID first
  if (providedId) {
    return providedId;
  }

  // Check for linked project
  const linkedId = getLinkedProjectId();
  if (linkedId) {
    const config = loadLocalProjectConfig();
    console.log(chalk.gray(`Using linked project: ${config?.projectName ?? linkedId}`));
    return linkedId;
  }

  // Prompt to select a project
  const result = await get<ProjectsListResponse>('/api/projects?limit=100');

  if (!result.ok) {
    console.log(chalk.red('Failed to fetch projects.'));
    console.log(chalk.gray(result.error.message));
    return null;
  }

  const { projects } = result.data;

  if (projects.length === 0) {
    console.log(chalk.yellow('No projects found.'));
    console.log();
    console.log('Create a project first:');
    console.log(chalk.cyan('  otto-cloud projects create'));
    return null;
  }

  const selectedProject = await select({
    message: 'Select a project:',
    choices: projects.map((p) => ({
      name: `${p.name} (${p.slug})`,
      value: p.id,
    })),
  });

  return selectedProject;
}

/**
 * Format duration in human-readable form
 */
function formatDuration(ms?: number): string {
  if (!ms) return '-';

  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

/**
 * Print a log entry with appropriate coloring
 */
function printLogEntry(entry: LogEntry): void {
  const timestamp = new Date(entry.timestamp).toLocaleTimeString();
  const prefix = chalk.gray(`[${timestamp}]`);

  switch (entry.type) {
    case 'stderr':
      console.log(`${prefix} ${chalk.red(entry.content)}`);
      break;
    case 'system':
      console.log(`${prefix} ${chalk.yellow(entry.content)}`);
      break;
    case 'stdout':
    default:
      console.log(`${prefix} ${entry.content}`);
      break;
  }
}

/**
 * Simple spinner for progress indication
 */
class Spinner {
  private frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  private current = 0;
  private interval: NodeJS.Timeout | null = null;
  private text: string;

  constructor(text: string) {
    this.text = text;
  }

  start(): void {
    process.stdout.write(`${this.frames[0]} ${this.text}`);
    this.interval = setInterval(() => {
      this.current = (this.current + 1) % this.frames.length;
      process.stdout.clearLine(0);
      process.stdout.cursorTo(0);
      process.stdout.write(`${this.frames[this.current]} ${this.text}`);
    }, 80);
  }

  update(text: string): void {
    this.text = text;
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    process.stdout.write(`${this.frames[this.current]} ${this.text}`);
  }

  stop(finalText?: string): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    if (finalText) {
      console.log(finalText);
    }
  }
}

/**
 * Start a new run
 */
async function startRun(options: {
  story?: string;
  agent?: string;
  project?: string;
  json?: boolean;
  watch?: boolean;
}): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  const projectId = await getProjectId(options.project);
  if (!projectId) {
    process.exit(1);
  }

  console.log();

  // Create the run
  const body: Record<string, string> = {};
  if (options.story) body.storyId = options.story;
  if (options.agent) body.agent = options.agent;

  const spinner = new Spinner('Starting run...');
  if (!options.json) {
    spinner.start();
  }

  const result = await post<RunResponse>(`/api/projects/${projectId}/runs`, body);

  if (!result.ok) {
    if (!options.json) {
      spinner.stop();
    }

    if (result.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-cloud login'));
      process.exit(1);
    }
    if (result.status === 400) {
      const error = result.error;
      if (error.error === 'NoOpenStories') {
        console.log(chalk.red('No open stories available.'));
        console.log(chalk.gray('All stories have been completed or are blocked.'));
        process.exit(1);
      }
      console.log(chalk.red('Failed to start run.'));
      console.log(chalk.gray(error.message));
      process.exit(1);
    }
    if (result.status === 404) {
      console.log(chalk.red('Project or story not found.'));
      console.log(chalk.gray(result.error.message));
      process.exit(1);
    }
    console.log(chalk.red('Failed to start run.'));
    console.log(chalk.gray(result.error.message));
    process.exit(1);
  }

  const { run } = result.data;

  if (!options.json) {
    spinner.stop(chalk.green('Run started!'));
  }

  if (options.json) {
    console.log(JSON.stringify({ run }, null, 2));
    return;
  }

  console.log();
  console.log(`  ${chalk.bold('Run ID:')}    ${run.id}`);
  console.log(`  ${chalk.bold('Status:')}    ${formatStatus(run.status)}`);
  console.log(`  ${chalk.bold('Agent:')}     ${run.agent}`);
  if (run.storyId) {
    console.log(`  ${chalk.bold('Story:')}     ${run.storyId}`);
  }

  // If watch mode is enabled, automatically start watching
  if (options.watch) {
    console.log();
    console.log(chalk.gray('Streaming logs...'));
    console.log();
    await watchRun(run.id, { project: projectId });
  } else {
    console.log();
    console.log('Watch the run:');
    console.log(chalk.cyan(`  otto-cloud runs watch ${run.id}`));
  }
}

/**
 * List recent runs
 */
async function listRuns(options: {
  status?: string;
  json?: boolean;
  project?: string;
  all?: boolean;
}): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  const projectId = await getProjectId(options.project);
  if (!projectId) {
    process.exit(1);
  }

  console.log();

  // Build query params
  const params = new URLSearchParams();
  if (options.all) {
    params.set('limit', '100');
  } else {
    params.set('limit', '20');
  }
  if (options.status) {
    params.set('status', options.status);
  }

  const result = await get<RunsListResponse>(`/api/projects/${projectId}/runs?${params.toString()}`);

  if (!result.ok) {
    if (result.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-cloud login'));
      process.exit(1);
    }
    if (result.status === 404) {
      console.log(chalk.red('Project not found.'));
      process.exit(1);
    }
    console.log(chalk.red('Failed to fetch runs.'));
    console.log(chalk.gray(result.error.message));
    process.exit(1);
  }

  const { runs, pagination } = result.data;

  if (options.json) {
    console.log(JSON.stringify({ runs, pagination }, null, 2));
    return;
  }

  if (runs.length === 0) {
    console.log(chalk.yellow('No runs found.'));
    console.log();
    console.log('Start a new run:');
    console.log(chalk.cyan('  otto-cloud runs start'));
    return;
  }

  // Format as table
  const table = formatTable(
    [
      { header: 'ID', key: 'id', maxWidth: 12 },
      { header: 'Story', key: 'storyId', maxWidth: 10, format: (v) => v ? String(v) : '-' },
      { header: 'Status', key: 'status', format: (v) => formatStatus(String(v)) },
      { header: 'Agent', key: 'agent', maxWidth: 8 },
      { header: 'Duration', key: 'durationMs', format: (v) => formatDuration(v as number | undefined) },
      { header: 'Started', key: 'createdAt', format: formatRelativeTime },
    ],
    runs as unknown as Record<string, unknown>[]
  );

  console.log(table);

  if (pagination.hasMore) {
    console.log();
    console.log(chalk.gray(`Showing ${runs.length} of ${pagination.total} runs. Use --all to show more.`));
  }
}

/**
 * View logs for a run
 */
async function viewLogs(
  runId: string,
  options: {
    follow?: boolean;
    project?: string;
  }
): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  const projectId = await getProjectId(options.project);
  if (!projectId) {
    process.exit(1);
  }

  if (options.follow) {
    // Use WebSocket for live streaming
    await watchRun(runId, { project: projectId });
  } else {
    // Fetch all logs via API
    console.log();
    console.log(chalk.gray('Fetching logs...'));
    console.log();

    let offset = 0;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const result = await get<LogsResponse>(
        `/api/projects/${projectId}/runs/${runId}/logs?limit=${limit}&offset=${offset}`
      );

      if (!result.ok) {
        if (result.status === 401) {
          console.log(chalk.red('Your session has expired. Please log in again.'));
          console.log(chalk.cyan('  otto-cloud login'));
          process.exit(1);
        }
        if (result.status === 404) {
          console.log(chalk.red('Run not found.'));
          process.exit(1);
        }
        console.log(chalk.red('Failed to fetch logs.'));
        console.log(chalk.gray(result.error.message));
        process.exit(1);
      }

      const { logs, pagination } = result.data;

      for (const log of logs) {
        printLogEntry(log);
      }

      hasMore = pagination.hasMore;
      offset += logs.length;
    }

    // Get run status to check completion
    const runResult = await get<RunResponse>(`/api/projects/${projectId}/runs/${runId}`);
    if (runResult.ok) {
      const { run } = runResult.data;
      console.log();
      console.log(chalk.gray('─'.repeat(40)));
      console.log(`Status: ${formatStatus(run.status)}`);
      if (run.errorMessage) {
        console.log(`Error: ${chalk.red(run.errorMessage)}`);
      }
      if (run.commitSha) {
        console.log(`Commit: ${chalk.cyan(run.commitSha)}`);
      }
      if (run.durationMs) {
        console.log(`Duration: ${formatDuration(run.durationMs)}`);
      }
    }
  }
}

/**
 * Watch a run in real-time via WebSocket
 */
async function watchRun(
  runId: string,
  options: {
    project?: string;
  }
): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  const projectId = await getProjectId(options.project);
  if (!projectId) {
    process.exit(1);
  }

  // First, verify the run exists and get its current status
  const runResult = await get<RunResponse>(`/api/projects/${projectId}/runs/${runId}`);
  if (!runResult.ok) {
    if (runResult.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-cloud login'));
      process.exit(1);
    }
    if (runResult.status === 404) {
      console.log(chalk.red('Run not found.'));
      process.exit(1);
    }
    console.log(chalk.red('Failed to fetch run.'));
    console.log(chalk.gray(runResult.error.message));
    process.exit(1);
  }

  const initialRun = runResult.data.run;

  // If run is already completed, just show the logs
  if (['success', 'failed', 'cancelled'].includes(initialRun.status)) {
    console.log();
    console.log(chalk.gray(`Run has already completed with status: ${formatStatus(initialRun.status)}`));
    console.log();
    await viewLogs(runId, { ...options, follow: false });

    // Exit with non-zero code if run failed
    if (initialRun.status === 'failed') {
      process.exit(1);
    }
    return;
  }

  console.log();
  console.log(chalk.gray(`Watching run ${runId}...`));
  console.log(chalk.gray('Press Ctrl+C to stop watching.'));
  console.log();

  // Set up WebSocket connection
  const apiUrl = getEffectiveApiUrl();
  const wsUrl = apiUrl.replace(/^http/, 'ws') + '/ws';

  // Import WebSocket dynamically (works in both Node.js)
  const { WebSocket } = await import('ws');

  // Get the API key for authentication
  const { getApiKey } = await import('../utils/auth.js');
  const apiKey = getApiKey();

  return new Promise<void>((resolve, reject) => {
    let ws: InstanceType<typeof WebSocket>;
    let pollInterval: NodeJS.Timeout | null = null;
    let lastStatus = initialRun.status;

    // Handle graceful shutdown
    const cleanup = () => {
      if (pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'unsubscribe', runId }));
        ws.close();
      }
    };

    process.on('SIGINT', () => {
      console.log();
      console.log(chalk.gray('Stopped watching.'));
      cleanup();
      resolve();
    });

    try {
      ws = new WebSocket(wsUrl, {
        headers: {
          Authorization: apiKey ? `Bearer ${apiKey}` : '',
        },
      });

      ws.on('open', () => {
        // Subscribe to run logs
        ws.send(JSON.stringify({ type: 'subscribe', runId }));
      });

      ws.on('message', (data: Buffer | string) => {
        try {
          const message = JSON.parse(data.toString()) as WSMessage;

          if (message.type === 'run.log') {
            for (const log of message.logs) {
              printLogEntry(log);
            }
          } else if (message.type === 'error') {
            console.log(chalk.red(`WebSocket error: ${message.error}`));
          }
        } catch {
          // Ignore parse errors
        }
      });

      ws.on('error', () => {
        // Connection error - fall back to polling
        console.log(chalk.yellow('WebSocket connection failed, falling back to polling...'));
        ws.close();

        // Start polling
        let lastLogTimestamp = new Date(0).toISOString();

        pollInterval = setInterval(async () => {
          try {
            // Check for new logs
            const logsResult = await get<LogsResponse>(
              `/api/projects/${projectId}/runs/${runId}/logs?limit=50&order=asc`
            );

            if (logsResult.ok) {
              for (const log of logsResult.data.logs) {
                if (log.timestamp > lastLogTimestamp) {
                  printLogEntry(log);
                  lastLogTimestamp = log.timestamp;
                }
              }
            }

            // Check run status
            const statusResult = await get<RunResponse>(`/api/projects/${projectId}/runs/${runId}`);
            if (statusResult.ok) {
              const { run } = statusResult.data;

              if (run.status !== lastStatus) {
                lastStatus = run.status;

                if (['success', 'failed', 'cancelled'].includes(run.status)) {
                  if (pollInterval) {
                    clearInterval(pollInterval);
                    pollInterval = null;
                  }

                  console.log();
                  console.log(chalk.gray('─'.repeat(40)));
                  console.log(`Status: ${formatStatus(run.status)}`);
                  if (run.errorMessage) {
                    console.log(`Error: ${chalk.red(run.errorMessage)}`);
                  }
                  if (run.commitSha) {
                    console.log(`Commit: ${chalk.cyan(run.commitSha)}`);
                  }
                  if (run.durationMs) {
                    console.log(`Duration: ${formatDuration(run.durationMs)}`);
                  }

                  if (run.status === 'failed') {
                    reject(new Error('Run failed'));
                  } else {
                    resolve();
                  }
                }
              }
            }
          } catch {
            // Ignore polling errors
          }
        }, 2000);
      });

      ws.on('close', () => {
        // WebSocket closed, check final status
        void (async () => {
          try {
            const finalResult = await get<RunResponse>(`/api/projects/${projectId}/runs/${runId}`);
            if (finalResult.ok) {
              const { run } = finalResult.data;

              if (['success', 'failed', 'cancelled'].includes(run.status)) {
                console.log();
                console.log(chalk.gray('─'.repeat(40)));
                console.log(`Status: ${formatStatus(run.status)}`);
                if (run.errorMessage) {
                  console.log(`Error: ${chalk.red(run.errorMessage)}`);
                }
                if (run.commitSha) {
                  console.log(`Commit: ${chalk.cyan(run.commitSha)}`);
                }
                if (run.durationMs) {
                  console.log(`Duration: ${formatDuration(run.durationMs)}`);
                }

                if (run.status === 'failed') {
                  process.exit(1);
                }
              }
            }
          } catch {
            // Ignore errors
          }
          resolve();
        })();
      });

      // Also poll for status changes since WebSocket might not notify
      pollInterval = setInterval(async () => {
        try {
          const statusResult = await get<RunResponse>(`/api/projects/${projectId}/runs/${runId}`);
          if (statusResult.ok) {
            const { run } = statusResult.data;

            if (run.status !== lastStatus) {
              lastStatus = run.status;

              if (['success', 'failed', 'cancelled'].includes(run.status)) {
                cleanup();

                console.log();
                console.log(chalk.gray('─'.repeat(40)));
                console.log(`Status: ${formatStatus(run.status)}`);
                if (run.errorMessage) {
                  console.log(`Error: ${chalk.red(run.errorMessage)}`);
                }
                if (run.commitSha) {
                  console.log(`Commit: ${chalk.cyan(run.commitSha)}`);
                }
                if (run.durationMs) {
                  console.log(`Duration: ${formatDuration(run.durationMs)}`);
                }

                if (run.status === 'failed') {
                  reject(new Error('Run failed'));
                } else {
                  resolve();
                }
              }
            }
          }
        } catch {
          // Ignore polling errors
        }
      }, 5000);

    } catch (error) {
      console.log(chalk.red('Failed to connect to WebSocket.'));
      if (error instanceof Error) {
        console.log(chalk.gray(error.message));
      }
      reject(error);
    }
  }).catch((error) => {
    if (error instanceof Error && error.message === 'Run failed') {
      process.exit(1);
    }
    throw error;
  });
}

// Build the runs command
export const runsCommand = new Command('runs')
  .description('Manage agent runs')
  .addCommand(
    new Command('start')
      .description('Start a new agent run')
      .option('--story <id>', 'Story ID to work on')
      .option('--agent <type>', 'Agent type (claude or openai)', 'claude')
      .option('--project <id>', 'Project ID (defaults to linked project)')
      .option('--json', 'Output as JSON')
      .option('--watch', 'Watch the run after starting')
      .action(async (options: { story?: string; agent?: string; project?: string; json?: boolean; watch?: boolean }) => {
        try {
          await startRun(options);
        } catch (error) {
          if (error instanceof Error && error.message.includes('User force closed')) {
            console.log();
            console.log(chalk.gray('Cancelled.'));
            process.exit(0);
          }
          throw error;
        }
      })
  )
  .addCommand(
    new Command('list')
      .description('List recent runs')
      .option('--status <status>', 'Filter by status (pending, running, success, failed, cancelled)')
      .option('--project <id>', 'Project ID (defaults to linked project)')
      .option('--json', 'Output as JSON')
      .option('--all', 'Show all runs (no pagination limit)')
      .action(async (options: { status?: string; project?: string; json?: boolean; all?: boolean }) => {
        try {
          await listRuns(options);
        } catch (error) {
          if (error instanceof Error && error.message.includes('User force closed')) {
            console.log();
            console.log(chalk.gray('Cancelled.'));
            process.exit(0);
          }
          throw error;
        }
      })
  )
  .addCommand(
    new Command('logs')
      .description('View logs for a run')
      .argument('<run-id>', 'Run ID')
      .option('--follow', 'Follow log output (stream new logs)')
      .option('--project <id>', 'Project ID (defaults to linked project)')
      .action(async (runId: string, options: { follow?: boolean; project?: string }) => {
        try {
          await viewLogs(runId, options);
        } catch (error) {
          if (error instanceof Error && error.message.includes('User force closed')) {
            console.log();
            console.log(chalk.gray('Cancelled.'));
            process.exit(0);
          }
          throw error;
        }
      })
  )
  .addCommand(
    new Command('watch')
      .description('Watch a run in real-time')
      .argument('<run-id>', 'Run ID')
      .option('--project <id>', 'Project ID (defaults to linked project)')
      .action(async (runId: string, options: { project?: string }) => {
        try {
          await watchRun(runId, options);
        } catch (error) {
          if (error instanceof Error && error.message.includes('User force closed')) {
            console.log();
            console.log(chalk.gray('Cancelled.'));
            process.exit(0);
          }
          throw error;
        }
      })
  );
