import { Command } from 'commander';
import chalk from 'chalk';

export const loginCommand = new Command('login')
  .description('Authenticate with Otto Cloud')
  .option('--api-key <key>', 'Use API key for authentication')
  .action(async (options: { apiKey?: string }) => {
    if (options.apiKey) {
      console.log(chalk.blue('Authenticating with API key...'));
      // TODO: Implement API key authentication (US-049)
      console.log(chalk.yellow('API key authentication not yet implemented'));
      console.log(chalk.gray('This feature will be available in a future release.'));
    } else {
      console.log(chalk.blue('Starting device flow authentication...'));
      console.log();
      console.log('To authenticate, please visit:');
      console.log(chalk.cyan('  https://cloud.otto.dev/device'));
      console.log();
      console.log('And enter this code:');
      console.log(chalk.bold.green('  XXXX-XXXX'));
      console.log();
      // TODO: Implement device flow authentication (US-049)
      console.log(chalk.yellow('Device flow authentication not yet implemented'));
      console.log(chalk.gray('This feature will be available in a future release.'));
    }
  });
