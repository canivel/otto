#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import { loginCommand } from './commands/login.js';
import { logoutCommand } from './commands/logout.js';
import { projectsCommand } from './commands/projects.js';
import { runsCommand } from './commands/runs.js';

const program = new Command();

program
  .name('otto-cloud')
  .description('CLI for Otto Cloud - interact with Otto Cloud from your terminal')
  .version('0.1.0');

// Add commands
program.addCommand(loginCommand);
program.addCommand(logoutCommand);
program.addCommand(projectsCommand);
program.addCommand(runsCommand);

// Handle unknown commands
program.on('command:*', (operands: string[]) => {
  console.error(chalk.red(`Error: Unknown command '${operands[0]}'`));
  console.log();
  program.outputHelp();
  process.exit(1);
});

// Parse arguments
program.parse();

// Show help if no command provided
if (!process.argv.slice(2).length) {
  program.outputHelp();
}
