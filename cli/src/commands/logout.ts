import { Command } from 'commander';
import chalk from 'chalk';
import { clearAuth, isAuthenticated, getConfigFile } from '../utils/auth.js';

export const logoutCommand = new Command('logout')
  .description('Log out from Otto Agent')
  .action(() => {
    if (!isAuthenticated()) {
      console.log(chalk.yellow('You are not logged in.'));
      return;
    }

    console.log(chalk.blue('Logging out...'));

    clearAuth();

    console.log(chalk.green('Successfully logged out.'));
    console.log(chalk.gray(`Removed credentials from: ${getConfigFile()}`));
  });
