/**
 * Otto Credential Sync - Core Library
 *
 * Shared logic for Windows and macOS credential sync clients.
 * This module handles:
 * - Authenticating with Otto server via Clerk OAuth
 * - Reading Claude credentials from local filesystem
 * - Syncing credentials to Otto server
 * - Keeping credentials alive with periodic Claude CLI pings
 * - Watching for credential file changes
 *
 * Authentication Flow:
 * 1. User runs the client
 * 2. Client opens browser to Otto login page
 * 3. User logs in with Clerk (Google, GitHub, email, etc.)
 * 4. Otto redirects back with a session token
 * 5. Client stores token securely and uses it for API calls
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';

/**
 * Configuration for the credential sync client
 */
export interface SyncConfig {
  /** Otto API server URL (e.g., https://otto.example.com or http://localhost:3005) */
  serverUrl: string;
  /** Otto frontend URL for OAuth login (optional, defaults to serverUrl) */
  frontendUrl?: string;
  /** Organization ID to sync credentials for (obtained after auth) */
  orgId?: string;
  /** Clerk session token (obtained after OAuth login) */
  sessionToken?: string;
  /** How often to check/sync credentials (ms) - default 5 minutes */
  syncIntervalMs?: number;
  /** How often to ping Claude CLI to keep credentials alive (ms) - default 30 minutes */
  keepAliveIntervalMs?: number;
  /** Path to Claude credentials file (auto-detected if not provided) */
  credentialsPath?: string;
  /** Path to store client config/auth (platform-specific) */
  configPath?: string;
}

/**
 * Stored authentication state
 */
export interface AuthState {
  sessionToken: string;
  orgId: string;
  userId: string;
  email: string | undefined;
  expiresAt: number | undefined;
}

/**
 * Claude credentials structure
 */
export interface ClaudeCredentials {
  claudeAiOauth?: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  };
}

/**
 * Sync status
 */
export interface SyncStatus {
  lastSyncAt: Date | null;
  lastSyncSuccess: boolean;
  lastError: string | null;
  credentialsFound: boolean;
  expiresAt: Date | null;
  isExpired: boolean;
  isExpiringSoon: boolean; // Within 1 hour
}

/**
 * Get the default Claude credentials path for the current platform
 */
export function getDefaultCredentialsPath(): string {
  const homeDir = os.homedir();
  return path.join(homeDir, '.claude', '.credentials.json');
}

/**
 * Read Claude credentials from the local filesystem
 */
export function readLocalCredentials(credentialsPath: string): ClaudeCredentials | null {
  try {
    if (!fs.existsSync(credentialsPath)) {
      return null;
    }
    const content = fs.readFileSync(credentialsPath, 'utf-8');
    return JSON.parse(content) as ClaudeCredentials;
  } catch (error) {
    console.error('[CredentialSync] Failed to read credentials:', error);
    return null;
  }
}

/**
 * Check if credentials are expired or expiring soon
 */
export function checkCredentialStatus(credentials: ClaudeCredentials | null): {
  isExpired: boolean;
  isExpiringSoon: boolean;
  expiresAt: Date | null;
  minutesUntilExpiry: number | null;
} {
  if (!credentials?.claudeAiOauth?.expiresAt) {
    return { isExpired: true, isExpiringSoon: false, expiresAt: null, minutesUntilExpiry: null };
  }

  const expiresAt = new Date(credentials.claudeAiOauth.expiresAt);
  const now = Date.now();
  const expiresMs = expiresAt.getTime();
  const minutesUntilExpiry = (expiresMs - now) / (60 * 1000);

  return {
    isExpired: expiresMs < now,
    isExpiringSoon: minutesUntilExpiry > 0 && minutesUntilExpiry < 60, // Less than 1 hour
    expiresAt,
    minutesUntilExpiry: minutesUntilExpiry > 0 ? minutesUntilExpiry : null,
  };
}

/**
 * Get the default config path for storing auth state
 */
export function getDefaultConfigPath(): string {
  const homeDir = os.homedir();
  if (process.platform === 'win32') {
    return path.join(homeDir, 'AppData', 'Local', 'OttoCredentialSync', 'config.json');
  }
  return path.join(homeDir, '.otto-credential-sync', 'config.json');
}

/**
 * Save authentication state to disk
 */
export function saveAuthState(configPath: string, authState: AuthState): void {
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(configPath, JSON.stringify(authState, null, 2), { mode: 0o600 });
}

/**
 * Load authentication state from disk
 */
export function loadAuthState(configPath: string): AuthState | null {
  try {
    if (!fs.existsSync(configPath)) {
      return null;
    }
    const content = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(content) as AuthState;
  } catch {
    return null;
  }
}

/**
 * Clear authentication state
 */
export function clearAuthState(configPath: string): void {
  if (fs.existsSync(configPath)) {
    fs.unlinkSync(configPath);
  }
}

/**
 * Auth callback data from the OAuth redirect
 */
export interface AuthCallbackData {
  code: string;  // Session token
  state: string;
  orgId: string;
  userId: string;
  email: string | undefined;
}

/**
 * Start local HTTP server to receive OAuth callback
 */
export async function startAuthCallbackServer(
  port: number = 18765
): Promise<AuthCallbackData> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '', `http://localhost:${port}`);

      if (url.pathname === '/callback') {
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');
        const orgId = url.searchParams.get('orgId');
        const userId = url.searchParams.get('userId');
        const email = url.searchParams.get('email') || undefined;
        const error = url.searchParams.get('error');

        if (error) {
          res.writeHead(400, { 'Content-Type': 'text/html' });
          res.end(`
            <html><body style="font-family: sans-serif; text-align: center; padding: 50px;">
              <h1>Authentication Failed</h1>
              <p>Error: ${error}</p>
              <p>You can close this window.</p>
            </body></html>
          `);
          server.close();
          reject(new Error(`OAuth error: ${error}`));
          return;
        }

        if (code && state && orgId && userId) {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <html><body style="font-family: sans-serif; text-align: center; padding: 50px;">
              <h1>Authentication Successful!</h1>
              <p>You can close this window and return to the Otto Credential Sync client.</p>
              <script>setTimeout(() => window.close(), 2000);</script>
            </body></html>
          `);
          server.close();
          resolve({ code, state, orgId, userId, email });
          return;
        }

        // Missing required params
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end(`
          <html><body style="font-family: sans-serif; text-align: center; padding: 50px;">
            <h1>Authentication Failed</h1>
            <p>Missing required parameters from server.</p>
            <p>You can close this window and try again.</p>
          </body></html>
        `);
        server.close();
        reject(new Error('Missing required auth parameters in callback'));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });

    server.listen(port, 'localhost', () => {
      console.log(`[Auth] Callback server listening on http://localhost:${port}`);
    });

    server.on('error', reject);

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error('Authentication timeout - no callback received'));
    }, 5 * 60 * 1000);
  });
}

/**
 * Exchange auth code for session token
 */
export async function exchangeCodeForToken(
  serverUrl: string,
  code: string,
  state: string
): Promise<AuthState> {
  const url = new URL('/api/auth/desktop-callback', serverUrl);

  const payload = JSON.stringify({ code, state });

  return new Promise((resolve, reject) => {
    const protocol = url.protocol === 'https:' ? https : http;

    const req = protocol.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200) {
            try {
              const authState = JSON.parse(data) as AuthState;
              resolve(authState);
            } catch {
              reject(new Error(`Invalid response: ${data}`));
            }
          } else {
            reject(new Error(`Server returned ${res.statusCode}: ${data}`));
          }
        });
      }
    );

    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });

    req.write(payload);
    req.end();
  });
}

/**
 * Sync credentials to Otto server (authenticated)
 */
export async function syncToServer(
  config: SyncConfig,
  credentials: ClaudeCredentials,
  authState: AuthState
): Promise<{ success: boolean; error?: string }> {
  const url = new URL('/api/claude-auth/sync', config.serverUrl);

  const payload = JSON.stringify({
    credentials,
  });

  return new Promise((resolve) => {
    const protocol = url.protocol === 'https:' ? https : http;

    const req = protocol.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Authorization': `Bearer ${authState.sessionToken}`,
          'X-Org-Id': authState.orgId,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200 || res.statusCode === 201) {
            resolve({ success: true });
          } else if (res.statusCode === 401) {
            resolve({ success: false, error: 'Authentication expired - please login again' });
          } else {
            resolve({
              success: false,
              error: `Server returned ${res.statusCode}: ${data}`
            });
          }
        });
      }
    );

    req.on('error', (error) => {
      resolve({ success: false, error: error.message });
    });

    req.setTimeout(30000, () => {
      req.destroy();
      resolve({ success: false, error: 'Request timeout' });
    });

    req.write(payload);
    req.end();
  });
}

/**
 * Ping Claude CLI to keep the OAuth session alive
 * Running a simple command refreshes the token if needed
 */
export async function pingClaudeCli(): Promise<{ success: boolean; error?: string }> {
  const { spawn } = await import('child_process');

  return new Promise((resolve) => {
    // Run 'claude --version' to trigger token refresh if needed
    const proc = spawn('claude', ['--version'], {
      shell: true,
      timeout: 30000,
    });

    let stdout = '';
    let stderr = '';

    proc.stdout?.on('data', (data) => (stdout += data));
    proc.stderr?.on('data', (data) => (stderr += data));

    proc.on('close', (code) => {
      if (code === 0) {
        resolve({ success: true });
      } else {
        resolve({ success: false, error: stderr || `Exit code ${code}` });
      }
    });

    proc.on('error', (error) => {
      resolve({ success: false, error: error.message });
    });
  });
}

/**
 * Main sync loop class
 */
export class CredentialSyncClient {
  private config: SyncConfig;
  private frontendUrl: string;
  private credentialsPath: string;
  private configPath: string;
  private status: SyncStatus;
  private authState: AuthState | null = null;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private keepAliveInterval: ReturnType<typeof setInterval> | null = null;
  private watcher: fs.FSWatcher | null = null;
  private isRunning = false;
  private onStatusChange?: (status: SyncStatus) => void;
  private onAuthRequired?: () => void;

  constructor(config: SyncConfig) {
    this.config = {
      syncIntervalMs: 5 * 60 * 1000, // 5 minutes default
      keepAliveIntervalMs: 30 * 60 * 1000, // 30 minutes default
      ...config,
    };
    // Frontend URL for OAuth login (may differ from API server in dev)
    this.frontendUrl = config.frontendUrl || config.serverUrl;
    this.credentialsPath = config.credentialsPath || getDefaultCredentialsPath();
    this.configPath = config.configPath || getDefaultConfigPath();
    this.status = {
      lastSyncAt: null,
      lastSyncSuccess: false,
      lastError: null,
      credentialsFound: false,
      expiresAt: null,
      isExpired: true,
      isExpiringSoon: false,
    };

    // Try to load existing auth state
    this.authState = loadAuthState(this.configPath);
  }

  /**
   * Check if authenticated
   */
  isAuthenticated(): boolean {
    return this.authState !== null;
  }

  /**
   * Get current user info
   */
  getUserInfo(): { email: string | undefined; orgId: string } | null {
    if (!this.authState) return null;
    return {
      email: this.authState.email,
      orgId: this.authState.orgId,
    };
  }

  /**
   * Set callback for when re-authentication is required
   */
  setOnAuthRequired(callback: () => void): void {
    this.onAuthRequired = callback;
  }

  /**
   * Perform OAuth login
   */
  async login(): Promise<void> {
    console.log('[CredentialSync] Starting authentication...');

    // Generate state for CSRF protection
    const state = Math.random().toString(36).substring(2, 15);

    // Start callback server
    const callbackPromise = startAuthCallbackServer(18765);

    // Open browser to login page (use frontend URL for OAuth flow)
    const loginUrl = new URL('/auth/desktop-login', this.frontendUrl);
    loginUrl.searchParams.set('state', state);
    loginUrl.searchParams.set('redirect_uri', 'http://localhost:18765/callback');

    console.log('[CredentialSync] Opening browser for login...');
    console.log(`[CredentialSync] If browser doesn't open, visit: ${loginUrl.toString()}`);

    // Open browser (platform-specific)
    const { exec } = await import('child_process');
    const openCommand = process.platform === 'win32'
      ? `start "" "${loginUrl.toString()}"`
      : process.platform === 'darwin'
        ? `open "${loginUrl.toString()}"`
        : `xdg-open "${loginUrl.toString()}"`;

    exec(openCommand);

    // Wait for callback - receives full auth data directly from the web page
    const authData = await callbackPromise;

    if (authData.state !== state) {
      throw new Error('State mismatch - possible CSRF attack');
    }

    // Create auth state from callback data (no additional server call needed)
    const newAuthState: AuthState = {
      sessionToken: authData.code,  // The "code" is actually the session token
      orgId: authData.orgId,
      userId: authData.userId,
      email: authData.email,
      expiresAt: undefined,  // Clerk tokens don't have a fixed expiry we track here
    };
    this.authState = newAuthState;

    // Save auth state
    saveAuthState(this.configPath, newAuthState);

    console.log(`[CredentialSync] Logged in as ${newAuthState.email || newAuthState.userId}`);
    console.log(`[CredentialSync] Organization: ${newAuthState.orgId}`);
  }

  /**
   * Logout and clear stored credentials
   */
  logout(): void {
    this.authState = null;
    clearAuthState(this.configPath);
    console.log('[CredentialSync] Logged out');
  }

  /**
   * Set status change callback
   */
  setOnStatusChange(callback: (status: SyncStatus) => void): void {
    this.onStatusChange = callback;
  }

  /**
   * Get current sync status
   */
  getStatus(): SyncStatus {
    return { ...this.status };
  }

  /**
   * Start the sync client
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      console.log('[CredentialSync] Already running');
      return;
    }

    console.log('[CredentialSync] Starting credential sync client');
    console.log(`[CredentialSync] Server: ${this.config.serverUrl}`);
    console.log(`[CredentialSync] Credentials path: ${this.credentialsPath}`);
    console.log(`[CredentialSync] Sync interval: ${this.config.syncIntervalMs}ms`);
    console.log(`[CredentialSync] Keep-alive interval: ${this.config.keepAliveIntervalMs}ms`);

    this.isRunning = true;

    // Initial sync
    await this.doSync();

    // Watch for file changes
    this.startFileWatcher();

    // Start periodic sync
    this.syncInterval = setInterval(
      () => void this.doSync(),
      this.config.syncIntervalMs
    );

    // Start keep-alive pings
    this.keepAliveInterval = setInterval(
      () => void this.doKeepAlive(),
      this.config.keepAliveIntervalMs
    );
  }

  /**
   * Stop the sync client
   */
  stop(): void {
    console.log('[CredentialSync] Stopping credential sync client');

    this.isRunning = false;

    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }

    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }

    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }

  /**
   * Perform a sync operation
   */
  private async doSync(): Promise<void> {
    console.log('[CredentialSync] Checking credentials...');

    // Read local credentials
    const credentials = readLocalCredentials(this.credentialsPath);

    if (!credentials) {
      this.updateStatus({
        credentialsFound: false,
        lastError: 'Credentials file not found',
        isExpired: true,
        isExpiringSoon: false,
        expiresAt: null,
      });
      console.log('[CredentialSync] No credentials found at', this.credentialsPath);
      return;
    }

    // Check expiration status
    const credStatus = checkCredentialStatus(credentials);

    this.updateStatus({
      credentialsFound: true,
      isExpired: credStatus.isExpired,
      isExpiringSoon: credStatus.isExpiringSoon,
      expiresAt: credStatus.expiresAt,
    });

    if (credStatus.isExpired) {
      console.log('[CredentialSync] Credentials are expired, running keep-alive...');
      await this.doKeepAlive();
      // Re-read after keep-alive attempt
      const refreshedCreds = readLocalCredentials(this.credentialsPath);
      if (refreshedCreds) {
        await this.syncCredentials(refreshedCreds);
      }
      return;
    }

    if (credStatus.isExpiringSoon) {
      console.log(`[CredentialSync] Credentials expiring soon (${Math.round(credStatus.minutesUntilExpiry!)} min), running keep-alive...`);
      await this.doKeepAlive();
    }

    // Sync to server
    await this.syncCredentials(credentials);
  }

  /**
   * Sync credentials to server
   */
  private async syncCredentials(credentials: ClaudeCredentials): Promise<void> {
    if (!this.authState) {
      console.log('[CredentialSync] Not authenticated, skipping sync');
      this.updateStatus({
        lastError: 'Not authenticated - please login',
      });
      this.onAuthRequired?.();
      return;
    }

    console.log('[CredentialSync] Syncing credentials to server...');

    const result = await syncToServer(this.config, credentials, this.authState);

    // Handle auth expiration
    if (result.error?.includes('Authentication expired')) {
      this.authState = null;
      clearAuthState(this.configPath);
      this.onAuthRequired?.();
    }

    if (result.success) {
      this.updateStatus({
        lastSyncAt: new Date(),
        lastSyncSuccess: true,
        lastError: null,
      });
      console.log('[CredentialSync] Sync successful');
    } else {
      this.updateStatus({
        lastSyncAt: new Date(),
        lastSyncSuccess: false,
        lastError: result.error || 'Unknown error',
      });
      console.error('[CredentialSync] Sync failed:', result.error);
    }
  }

  /**
   * Perform keep-alive ping
   */
  private async doKeepAlive(): Promise<void> {
    console.log('[CredentialSync] Running Claude CLI keep-alive...');

    const result = await pingClaudeCli();

    if (result.success) {
      console.log('[CredentialSync] Keep-alive successful, tokens should be refreshed');
      // Trigger a sync after keep-alive to upload refreshed tokens
      setTimeout(() => void this.doSync(), 2000);
    } else {
      console.error('[CredentialSync] Keep-alive failed:', result.error);
    }
  }

  /**
   * Start watching credentials file for changes
   */
  private startFileWatcher(): void {
    const dir = path.dirname(this.credentialsPath);
    const filename = path.basename(this.credentialsPath);

    try {
      // Ensure directory exists
      if (!fs.existsSync(dir)) {
        console.log('[CredentialSync] Credentials directory does not exist yet');
        return;
      }

      this.watcher = fs.watch(dir, (eventType, changedFile) => {
        if (changedFile === filename && eventType === 'change') {
          console.log('[CredentialSync] Credentials file changed, triggering sync...');
          // Debounce: wait a bit for file write to complete
          setTimeout(() => void this.doSync(), 500);
        }
      });

      console.log('[CredentialSync] Watching for credential file changes');
    } catch (error) {
      console.error('[CredentialSync] Failed to start file watcher:', error);
    }
  }

  /**
   * Update status and notify listeners
   */
  private updateStatus(updates: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...updates };
    this.onStatusChange?.(this.status);
  }
}
