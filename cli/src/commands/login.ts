import { Command } from 'commander';
import chalk from 'chalk';
import { setApiKey, setOrgId, isAuthenticated, getApiUrl, getConfigFile } from '../utils/auth.js';

/**
 * Default API URL
 */
const DEFAULT_API_URL = 'http://localhost:3000';

/**
 * Get the API URL from environment or config
 */
function getEffectiveApiUrl(): string {
  const envUrl = process.env['OTTO_API_URL'];
  if (envUrl) {
    return envUrl;
  }
  const configUrl = getApiUrl();
  // If config URL is the production default but we're likely in dev, use localhost
  if (configUrl === 'https://api.otto.dev') {
    return DEFAULT_API_URL;
  }
  return configUrl;
}

/**
 * Device code response from the API
 */
interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
}

/**
 * Token response from the API
 */
interface TokenResponse {
  access_token: string;
  token_type: string;
  org_id: string;
}

/**
 * Error response from the API
 */
interface ErrorResponse {
  error: string;
  error_description?: string;
}

/**
 * Request a device code from the API
 */
async function requestDeviceCode(apiUrl: string): Promise<DeviceCodeResponse> {
  const response = await fetch(`${apiUrl}/api/auth/device/code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    const error = (await response.json()) as ErrorResponse;
    throw new Error(error.error_description ?? error.error ?? 'Failed to request device code');
  }

  return response.json() as Promise<DeviceCodeResponse>;
}

/**
 * Poll for token using device code
 */
async function pollForToken(
  apiUrl: string,
  deviceCode: string
): Promise<TokenResponse | null> {
  const response = await fetch(`${apiUrl}/api/auth/device/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });

  if (response.ok) {
    return response.json() as Promise<TokenResponse>;
  }

  const error = (await response.json()) as ErrorResponse;

  // authorization_pending is expected while waiting
  if (error.error === 'authorization_pending') {
    return null;
  }

  // expired_token means the code has expired
  if (error.error === 'expired_token') {
    throw new Error(error.error_description ?? 'Device code has expired. Please try again.');
  }

  throw new Error(error.error_description ?? error.error ?? 'Failed to get token');
}

/**
 * Validate an API key by making a test request
 */
async function validateApiKey(apiUrl: string, apiKey: string): Promise<{ valid: boolean; orgId?: string }> {
  try {
    // Try to list API keys to validate the key
    const response = await fetch(`${apiUrl}/api/api-keys`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    if (response.ok) {
      // We can't easily get the orgId from this endpoint, but the key is valid
      return { valid: true };
    }

    return { valid: false };
  } catch {
    return { valid: false };
  }
}

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Open a URL in the default browser
 */
async function openBrowser(url: string): Promise<void> {
  const { exec } = await import('child_process');
  const { platform } = await import('os');

  const cmd = platform() === 'win32'
    ? `start "" "${url}"`
    : platform() === 'darwin'
    ? `open "${url}"`
    : `xdg-open "${url}"`;

  return new Promise((resolve, reject) => {
    exec(cmd, (error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

export const loginCommand = new Command('login')
  .description('Authenticate with Otto Cloud')
  .option('--api-key <key>', 'Use API key for authentication')
  .option('--api-url <url>', 'Override API URL')
  .option('--no-browser', 'Do not automatically open browser')
  .action(async (options: { apiKey?: string; apiUrl?: string; browser?: boolean }) => {
    const apiUrl = options.apiUrl ?? getEffectiveApiUrl();

    // Check if already authenticated
    if (isAuthenticated() && !options.apiKey) {
      console.log(chalk.yellow('You are already logged in.'));
      console.log(chalk.gray(`Config file: ${getConfigFile()}`));
      console.log();
      console.log('To log in with a different account, run:');
      console.log(chalk.cyan('  otto-cloud logout'));
      console.log(chalk.cyan('  otto-cloud login'));
      return;
    }

    if (options.apiKey) {
      // API key authentication
      console.log(chalk.blue('Validating API key...'));

      const validation = await validateApiKey(apiUrl, options.apiKey);

      if (!validation.valid) {
        console.log(chalk.red('Invalid API key.'));
        console.log(chalk.gray('Please check your API key and try again.'));
        process.exit(1);
      }

      // Store the API key
      setApiKey(options.apiKey);

      console.log();
      console.log(chalk.green('Successfully authenticated with API key!'));
      console.log(chalk.gray(`Config saved to: ${getConfigFile()}`));
    } else {
      // Device flow authentication
      console.log(chalk.blue('Starting device flow authentication...'));
      console.log();

      try {
        // Request device code
        const deviceCode = await requestDeviceCode(apiUrl);

        console.log('To authenticate, please visit:');
        console.log(chalk.cyan(`  ${deviceCode.verification_uri}`));
        console.log();
        console.log('And enter this code:');
        console.log(chalk.bold.green(`  ${deviceCode.user_code}`));
        console.log();
        console.log(chalk.gray(`Or visit: ${deviceCode.verification_uri_complete}`));
        console.log();

        // Try to open browser automatically
        if (options.browser !== false) {
          try {
            await openBrowser(deviceCode.verification_uri_complete);
            console.log(chalk.gray('Opening browser...'));
          } catch {
            // Browser open failed, user can copy the URL
            console.log(chalk.gray('Could not open browser automatically. Please copy the URL above.'));
          }
        }

        console.log(chalk.gray(`Waiting for authorization (expires in ${deviceCode.expires_in} seconds)...`));
        console.log();

        // Poll for token
        const pollInterval = (deviceCode.interval || 5) * 1000;
        const expiresAt = Date.now() + (deviceCode.expires_in * 1000);

        while (Date.now() < expiresAt) {
          const token = await pollForToken(apiUrl, deviceCode.device_code);

          if (token) {
            // Success! Store the token
            setApiKey(token.access_token);
            if (token.org_id) {
              setOrgId(token.org_id);
            }

            console.log(chalk.green('Successfully authenticated!'));
            console.log(chalk.gray(`Config saved to: ${getConfigFile()}`));
            return;
          }

          // Wait before polling again
          await sleep(pollInterval);
          process.stdout.write('.');
        }

        console.log();
        console.log(chalk.red('Device code expired.'));
        console.log(chalk.gray('Please try again.'));
        process.exit(1);
      } catch (error) {
        console.log();
        console.log(chalk.red('Authentication failed.'));
        if (error instanceof Error) {
          console.log(chalk.gray(error.message));
        }
        process.exit(1);
      }
    }
  });
