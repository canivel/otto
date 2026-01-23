/**
 * CLI projects commands
 * Manage Otto Agent projects from the terminal
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { input, select, confirm } from '@inquirer/prompts';
import { isAuthenticated, getOrgId, setOrgId } from '../utils/auth.js';
import { get, post } from '../utils/api.js';
import { formatTable, formatStatus, formatDate, formatRelativeTime } from '../utils/table.js';
import {
  loadLocalProjectConfig,
  saveLocalProjectConfig,
  getProjectConfigPath,
  getLinkedProjectId,
  type LocalProjectConfig,
} from '../utils/project.js';

/**
 * Project data from API
 */
interface Project {
  id: string;
  name: string;
  slug: string;
  description?: string;
  githubRepoUrl?: string;
  defaultBranch?: string;
  defaultAgent?: string;
  status: string;
  createdAt: string;
  updatedAt: string;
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
 * Single project response
 */
interface ProjectResponse {
  project: Project;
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
 * Check authentication and prompt for login if not authenticated
 */
function requireAuth(): boolean {
  if (!isAuthenticated()) {
    console.log(chalk.red('You are not logged in.'));
    console.log();
    console.log('Please log in first:');
    console.log(chalk.cyan('  otto-agent login'));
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
    // Try to fetch orgs and select one
    const result = await get<OrganizationsResponse>('/api/orgs');

    if (!result.ok) {
      if (result.status === 401) {
        console.log(chalk.red('Your session has expired. Please log in again.'));
        console.log(chalk.cyan('  otto-agent login'));
        return false;
      }
      console.log(chalk.red('Failed to fetch organizations.'));
      console.log(chalk.gray(result.error.message));
      return false;
    }

    const orgs = result.data.organizations;

    if (orgs.length === 0) {
      console.log(chalk.yellow('You are not a member of any organizations.'));
      console.log(chalk.gray('Please create or join an organization in the Otto Agent web app.'));
      return false;
    }

    if (orgs.length === 1) {
      // Auto-select single org
      orgId = orgs[0].id;
      setOrgId(orgId);
      console.log(chalk.gray(`Using organization: ${orgs[0].name}`));
    } else {
      // Prompt user to select an org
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
 * List all projects in the organization
 */
async function listProjects(options: { json?: boolean; all?: boolean }): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  console.log();

  // Fetch projects with pagination
  const limit = options.all ? 1000 : 20;
  const result = await get<ProjectsListResponse>(`/api/projects?limit=${limit}`);

  if (!result.ok) {
    if (result.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-agent login'));
      process.exit(1);
    }
    if (result.status === 403) {
      console.log(chalk.red('You do not have access to this organization.'));
      process.exit(1);
    }
    console.log(chalk.red('Failed to fetch projects.'));
    console.log(chalk.gray(result.error.message));
    process.exit(1);
  }

  const { projects, pagination } = result.data;

  if (options.json) {
    console.log(JSON.stringify({ projects, pagination }, null, 2));
    return;
  }

  if (projects.length === 0) {
    console.log(chalk.yellow('No projects found.'));
    console.log();
    console.log('Create your first project:');
    console.log(chalk.cyan('  otto-agent projects create'));
    return;
  }

  // Format as table
  const table = formatTable(
    [
      { header: 'ID', key: 'id', maxWidth: 12 },
      { header: 'Name', key: 'name', maxWidth: 30 },
      { header: 'Status', key: 'status', format: (v) => formatStatus(String(v)) },
      { header: 'Agent', key: 'defaultAgent', format: (v) => v ? String(v) : 'claude' },
      { header: 'Updated', key: 'updatedAt', format: formatRelativeTime },
    ],
    projects as unknown as Record<string, unknown>[]
  );

  console.log(table);

  if (pagination.hasMore) {
    console.log();
    console.log(chalk.gray(`Showing ${projects.length} of ${pagination.total} projects. Use --all to show all.`));
  }
}

/**
 * Create a new project interactively
 */
async function createProject(options: { name?: string; description?: string; agent?: string; json?: boolean }): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  console.log();

  // Gather project details
  let name = options.name;
  let description = options.description;
  let agent = options.agent;

  if (!name) {
    name = await input({
      message: 'Project name:',
      validate: (value) => {
        if (!value.trim()) {
          return 'Project name is required';
        }
        return true;
      },
    });
  }

  if (description === undefined) {
    description = await input({
      message: 'Description (optional):',
    });
  }

  if (!agent) {
    agent = await select({
      message: 'Default AI agent:',
      choices: [
        { name: 'Claude (Anthropic)', value: 'claude' },
        { name: 'OpenAI', value: 'openai' },
      ],
      default: 'claude',
    });
  }

  // Create the project
  const result = await post<ProjectResponse>('/api/projects', {
    name: name.trim(),
    description: description?.trim() || undefined,
    defaultAgent: agent,
  });

  if (!result.ok) {
    if (result.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-agent login'));
      process.exit(1);
    }
    if (result.status === 409) {
      console.log(chalk.red('A project with this name already exists.'));
      console.log(chalk.gray('Please choose a different name.'));
      process.exit(1);
    }
    console.log(chalk.red('Failed to create project.'));
    console.log(chalk.gray(result.error.message));
    process.exit(1);
  }

  const { project } = result.data;

  if (options.json) {
    console.log(JSON.stringify({ project }, null, 2));
    return;
  }

  console.log();
  console.log(chalk.green('Project created successfully!'));
  console.log();
  console.log(`  ${chalk.bold('ID:')}          ${project.id}`);
  console.log(`  ${chalk.bold('Name:')}        ${project.name}`);
  console.log(`  ${chalk.bold('Slug:')}        ${project.slug}`);
  if (project.description) {
    console.log(`  ${chalk.bold('Description:')} ${project.description}`);
  }
  console.log(`  ${chalk.bold('Agent:')}       ${project.defaultAgent ?? 'claude'}`);
  console.log(`  ${chalk.bold('Status:')}      ${formatStatus(project.status)}`);

  // Offer to link the project
  console.log();
  const shouldLink = await confirm({
    message: 'Link this project to the current directory?',
    default: true,
  });

  if (shouldLink) {
    await linkProject(project.id, project.name);
  }
}

/**
 * Link the current directory to a project
 */
async function linkProject(projectId?: string, projectName?: string): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  const orgId = getOrgId();

  // If no project ID provided, let user select from list
  if (!projectId) {
    const result = await get<ProjectsListResponse>('/api/projects?limit=100');

    if (!result.ok) {
      console.log(chalk.red('Failed to fetch projects.'));
      console.log(chalk.gray(result.error.message));
      process.exit(1);
    }

    const { projects } = result.data;

    if (projects.length === 0) {
      console.log(chalk.yellow('No projects found.'));
      console.log();
      console.log('Create a project first:');
      console.log(chalk.cyan('  otto-agent projects create'));
      process.exit(1);
    }

    projectId = await select({
      message: 'Select a project to link:',
      choices: projects.map((p) => ({
        name: `${p.name} (${p.slug})`,
        value: p.id,
        description: p.description,
      })),
    });

    const project = projects.find((p) => p.id === projectId);
    projectName = project?.name;
  }

  // Verify project exists if ID was provided directly
  if (!projectName) {
    const result = await get<ProjectResponse>(`/api/projects/${projectId}`);

    if (!result.ok) {
      if (result.status === 404) {
        console.log(chalk.red('Project not found.'));
        console.log(chalk.gray(`ID: ${projectId}`));
        process.exit(1);
      }
      console.log(chalk.red('Failed to fetch project.'));
      console.log(chalk.gray(result.error.message));
      process.exit(1);
    }

    projectName = result.data.project.name;
  }

  // Check if already linked
  const existingConfig = loadLocalProjectConfig();
  if (existingConfig?.projectId) {
    const shouldOverwrite = await confirm({
      message: `This directory is already linked to project "${existingConfig.projectName ?? existingConfig.projectId}". Overwrite?`,
      default: false,
    });

    if (!shouldOverwrite) {
      console.log(chalk.gray('Link cancelled.'));
      return;
    }
  }

  // Save the link
  const config: LocalProjectConfig = {
    projectId,
    projectName,
    orgId,
    linkedAt: new Date().toISOString(),
  };

  saveLocalProjectConfig(config);

  console.log();
  console.log(chalk.green(`Linked to project: ${projectName}`));
  console.log(chalk.gray(`Config saved to: ${getProjectConfigPath()}`));
  console.log();
  console.log('You can now run:');
  console.log(chalk.cyan('  otto-agent runs start'));
}

/**
 * Show project details
 */
async function showProject(projectId?: string, options?: { json?: boolean }): Promise<void> {
  if (!requireAuth()) {
    process.exit(1);
  }

  const hasOrg = await ensureOrgSelected();
  if (!hasOrg) {
    process.exit(1);
  }

  // Use linked project if no ID provided
  if (!projectId) {
    projectId = getLinkedProjectId() ?? undefined;

    if (!projectId) {
      console.log(chalk.red('No project specified.'));
      console.log();
      console.log('Either provide a project ID:');
      console.log(chalk.cyan('  otto-agent projects show <project-id>'));
      console.log();
      console.log('Or link a project first:');
      console.log(chalk.cyan('  otto-agent projects link'));
      process.exit(1);
    }

    console.log(chalk.gray(`Using linked project: ${projectId}`));
  }

  const result = await get<ProjectResponse>(`/api/projects/${projectId}`);

  if (!result.ok) {
    if (result.status === 401) {
      console.log(chalk.red('Your session has expired. Please log in again.'));
      console.log(chalk.cyan('  otto-agent login'));
      process.exit(1);
    }
    if (result.status === 404) {
      console.log(chalk.red('Project not found.'));
      console.log(chalk.gray(`ID: ${projectId}`));
      process.exit(1);
    }
    console.log(chalk.red('Failed to fetch project.'));
    console.log(chalk.gray(result.error.message));
    process.exit(1);
  }

  const { project } = result.data;

  if (options?.json) {
    console.log(JSON.stringify({ project }, null, 2));
    return;
  }

  console.log();
  console.log(chalk.bold.white(project.name));
  console.log(chalk.gray('─'.repeat(40)));
  console.log();
  console.log(`  ${chalk.bold('ID:')}            ${project.id}`);
  console.log(`  ${chalk.bold('Slug:')}          ${project.slug}`);
  console.log(`  ${chalk.bold('Status:')}        ${formatStatus(project.status)}`);
  console.log(`  ${chalk.bold('Default Agent:')} ${project.defaultAgent ?? 'claude'}`);

  if (project.description) {
    console.log();
    console.log(`  ${chalk.bold('Description:')}`);
    console.log(`    ${project.description}`);
  }

  if (project.githubRepoUrl) {
    console.log();
    console.log(`  ${chalk.bold('GitHub:')}`);
    console.log(`    ${chalk.cyan(project.githubRepoUrl)}`);
    if (project.defaultBranch) {
      console.log(`    Branch: ${project.defaultBranch}`);
    }
  }

  console.log();
  console.log(`  ${chalk.bold('Created:')}      ${formatDate(project.createdAt)}`);
  console.log(`  ${chalk.bold('Updated:')}      ${formatRelativeTime(project.updatedAt)}`);
}

/**
 * Unlink the current directory from a project
 */
async function unlinkProject(): Promise<void> {
  const config = loadLocalProjectConfig();

  if (!config?.projectId) {
    console.log(chalk.yellow('This directory is not linked to any project.'));
    return;
  }

  const shouldUnlink = await confirm({
    message: `Unlink from project "${config.projectName ?? config.projectId}"?`,
    default: false,
  });

  if (!shouldUnlink) {
    console.log(chalk.gray('Unlink cancelled.'));
    return;
  }

  const { unlinkSync, existsSync } = await import('fs');
  const configPath = getProjectConfigPath();

  if (existsSync(configPath)) {
    unlinkSync(configPath);
  }

  console.log(chalk.green('Project unlinked successfully.'));
}

// Build the projects command
export const projectsCommand = new Command('projects')
  .description('Manage Otto Agent projects')
  .addCommand(
    new Command('list')
      .description('List all projects in the current organization')
      .option('--json', 'Output as JSON')
      .option('--all', 'Show all projects (no pagination limit)')
      .action(async (options: { json?: boolean; all?: boolean }) => {
        try {
          await listProjects(options);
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
    new Command('create')
      .description('Create a new project')
      .option('--name <name>', 'Project name')
      .option('--description <description>', 'Project description')
      .option('--agent <agent>', 'Default AI agent (claude or openai)')
      .option('--json', 'Output as JSON')
      .action(async (options: { name?: string; description?: string; agent?: string; json?: boolean }) => {
        try {
          await createProject(options);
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
    new Command('link')
      .description('Link current directory to a project')
      .argument('[project-id]', 'Project ID to link')
      .action(async (projectId?: string) => {
        try {
          await linkProject(projectId);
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
    new Command('unlink')
      .description('Unlink current directory from project')
      .action(async () => {
        try {
          await unlinkProject();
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
    new Command('show')
      .description('Show project details')
      .argument('[project-id]', 'Project ID (defaults to linked project)')
      .option('--json', 'Output as JSON')
      .action(async (projectId?: string, options?: { json?: boolean }) => {
        try {
          await showProject(projectId, options);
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
