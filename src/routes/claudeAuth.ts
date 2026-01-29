/**
 * Claude Authentication Routes
 * Handles Claude Code CLI credential management for SaaS users
 *
 * Flow:
 * 1. User runs `claude login` on their local machine
 * 2. Completes OAuth in browser
 * 3. Copies credentials from ~/.claude/.credentials.json
 * 4. Uploads credentials through POST /api/claude-auth/upload
 */

import { Router, Request, Response } from 'express';
import { spawn } from 'child_process';
import { writeFile, mkdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { requireAuth } from '../middleware/requireAuth.js';
import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import { getOrgByClerkId, getOrgById, getMembership } from '../services/organizationService.js';
import {
  getClaudeCredentialStatus,
  revokeClaudeCredentials,
  storeClaudeCredentials,
  getClaudeCredentials,
  storeOAuthToken,
  hasOAuthToken,
  getOAuthToken,
} from '../services/claudeAuthService.js';
import { resumePausedProjectsForOrg } from '../services/orchestratorService.js';

const router = Router();

/**
 * GET /api/claude-auth/status
 * Get the current Claude authentication status for the organization
 */
router.get('/status', requireAuth, (req: Request, res: Response): void => {
  void handleGetStatus(req, res);
});

async function handleGetStatus(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    const status = await getClaudeCredentialStatus(org.id);

    res.json({
      connected: status.connected,
      expired: status.expired,
      expiresInDays: status.expiresInDays,
      connectedBy: status.connectedBy,
      connectedAt: status.connectedAt?.toISOString(),
      expiresAt: status.expiresAt?.toISOString(),
      lastUsedAt: status.lastUsedAt?.toISOString(),
    });
  } catch (error) {
    console.error('[ClaudeAuth] Error getting status:', error);
    res.status(500).json({
      error: 'Failed to get authentication status',
    });
  }
}

/**
 * POST /api/claude-auth/upload
 * Upload Claude credentials for the organization
 */
router.post('/upload', requireAuth, (req: Request, res: Response): void => {
  void handleUpload(req, res);
});

async function handleUpload(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this organization' });
      return;
    }

    // Validate credentials structure
    const { credentials } = req.body;
    if (!credentials || typeof credentials !== 'object') {
      res.status(400).json({ error: 'Missing credentials in request body' });
      return;
    }

    if (!credentials.claudeAiOauth?.accessToken) {
      res.status(400).json({ error: 'Invalid credentials format. Missing OAuth access token.' });
      return;
    }

    // Store the credentials
    await storeClaudeCredentials(org.id, user.id, credentials);

    console.log(`[ClaudeAuth] Credentials uploaded for org ${org.id} by user ${user.id}`);

    // Auto-resume any paused projects for this org
    const resumedCount = await resumePausedProjectsForOrg(org.id);
    if (resumedCount > 0) {
      console.log(`[ClaudeAuth] Auto-resumed ${resumedCount} paused project(s) for org ${org.id}`);
    }

    res.json({ success: true, resumedProjects: resumedCount });
  } catch (error) {
    console.error('[ClaudeAuth] Error uploading credentials:', error);
    res.status(500).json({
      error: 'Failed to upload credentials',
    });
  }
}

/**
 * DELETE /api/claude-auth
 * Revoke Claude credentials for the organization
 */
router.delete('/', requireAuth, (req: Request, res: Response): void => {
  void handleRevoke(req, res);
});

async function handleRevoke(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this organization' });
      return;
    }

    await revokeClaudeCredentials(org.id);

    res.json({ success: true });
  } catch (error) {
    console.error('[ClaudeAuth] Error revoking credentials:', error);
    res.status(500).json({
      error: 'Failed to revoke credentials',
    });
  }
}

/**
 * POST /api/claude-auth/test
 * Test Claude credentials by running a simple command in an isolated container
 * This verifies the credentials work in the same environment as agent runs
 */
router.post('/test', requireAuth, (req: Request, res: Response): void => {
  void handleTest(req, res);
});

async function handleTest(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this organization' });
      return;
    }

    // Get user's name for personalized welcome message
    const userName = user.name || user.email?.split('@')[0] || 'there';

    // First try OAuth token (preferred method)
    const oauthToken = await getOAuthToken(org.id);
    if (oauthToken) {
      const result = await runOAuthTokenTest(oauthToken, userName);
      res.json(result);
      return;
    }

    // Fall back to credentials JSON
    const credentials = await getClaudeCredentials(org.id);
    if (!credentials) {
      res.status(400).json({
        success: false,
        error: 'No credentials found. Please upload credentials or enter an OAuth token first.'
      });
      return;
    }

    // Run the test in an isolated environment
    const result = await runCredentialTest(org.id, credentials as Record<string, unknown>, userName);

    res.json(result);
  } catch (error) {
    console.error('[ClaudeAuth] Error testing credentials:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to test credentials',
    });
  }
}

/**
 * Run OAuth token test using CLAUDE_CODE_OAUTH_TOKEN environment variable
 * This is the preferred method - uses Claude Code subscription, not API
 */
async function runOAuthTokenTest(
  oauthToken: string,
  userName: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  // Real test - ask Claude to solve a simple math problem
  const testPrompt = `What is 7 + 5? Reply with ONLY the number, nothing else.`;

  return new Promise((resolve) => {
    // Build clean environment - only include necessary vars, NO API keys
    const testEnv: Record<string, string | undefined> = {
      // Only copy safe environment variables
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      // Set OAuth token - this is the ONLY authentication method
      CLAUDE_CODE_OAUTH_TOKEN: oauthToken,
      // Disable colors for cleaner output
      NO_COLOR: '1',
      FORCE_COLOR: '0',
    };

    const claude = spawn('claude', ['-p', testPrompt], {
      shell: true,
      timeout: 30000,
      env: testEnv
    });

    let stdout = '';
    let stderr = '';

    claude.stdout?.on('data', (data) => { stdout += data.toString(); });
    claude.stderr?.on('data', (data) => { stderr += data.toString(); });

    claude.on('error', (err) => {
      resolve({
        success: false,
        error: `Claude CLI not available: ${err.message}. Install with: npm install -g @anthropic-ai/claude-code`
      });
    });

    claude.on('close', (code) => {
      const combinedOutput = stdout + stderr;

      // Check for authentication errors
      if (combinedOutput.includes('authentication_error') ||
          combinedOutput.includes('Invalid token') ||
          combinedOutput.includes('Unauthorized') ||
          combinedOutput.includes('401')) {
        resolve({
          success: false,
          error: 'OAuth token is invalid or expired. Run `claude setup-token` to get a new one.'
        });
        return;
      }

      // Check for rate limit
      if (combinedOutput.includes('rate_limit')) {
        resolve({
          success: false,
          error: 'Rate limit reached. Your token is valid but usage limits were hit.'
        });
        return;
      }

      // Check if Claude CLI not found
      if (combinedOutput.includes('ENOENT') || combinedOutput.includes('command not found')) {
        resolve({
          success: false,
          error: 'Claude CLI not found. Install it with: npm install -g @anthropic-ai/claude-code'
        });
        return;
      }

      // Check if we got a valid response
      if (code === 0 && stdout.trim().length > 0) {
        // Verify Claude actually responded with something intelligent
        const response = stdout.trim();
        const containsMathAnswer = response.includes('12');

        if (containsMathAnswer) {
          resolve({
            success: true,
            message: `✓ OAuth token authenticated successfully!\n✓ Claude responded correctly: "${response}"\n✓ Using Claude Code subscription (not API credits)`
          });
        } else {
          // Got a response but not the expected answer - still valid auth
          resolve({
            success: true,
            message: `✓ OAuth token authenticated successfully!\n✓ Claude responded: "${response.substring(0, 100)}${response.length > 100 ? '...' : ''}"\n✓ Using Claude Code subscription (not API credits)`
          });
        }
        return;
      }

      // If exit code 0 but no output
      if (code === 0) {
        resolve({
          success: true,
          message: `OAuth token connected successfully! (No output received but authentication succeeded)`
        });
        return;
      }

      // Otherwise, it's a failure
      const errorOutput = stderr || stdout || 'Unknown error';
      resolve({
        success: false,
        error: `Test failed: ${errorOutput.trim().substring(0, 200)}`
      });
    });
  });
}

/**
 * Run a credential test in an isolated container
 * Creates a temporary pod that runs a test prompt to verify authentication
 */
async function runCredentialTest(
  orgId: string,
  credentials: Record<string, unknown>,
  userName: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  // For local development without K8s, use a local Docker container or direct CLI test
  // For production, use K8s pods

  const useK8s = process.env.K8S_ENABLED === 'true' || process.env.KUBECONFIG;

  if (useK8s) {
    return runK8sCredentialTest(orgId, credentials, userName);
  } else {
    return runLocalCredentialTest(credentials, userName);
  }
}

/**
 * Run credential test using a local Docker container
 * Used for development when K8s is not available
 */
async function runLocalCredentialTest(
  credentials: Record<string, unknown>,
  userName: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  // Create temp directory for credentials
  const testDir = join(tmpdir(), `claude-test-${Date.now()}`);
  const claudeDir = join(testDir, '.claude');
  const credentialsPath = join(claudeDir, '.credentials.json');

  // Simple test prompt
  const testPrompt = `Say: "Connection successful! Hi ${userName}, your Claude credentials are working."`;

  try {
    await mkdir(claudeDir, { recursive: true });
    await writeFile(credentialsPath, JSON.stringify(credentials));

    // Try to run claude with a test prompt in a Docker container
    const dockerResult = await new Promise<{ success: boolean; message?: string; error?: string }>((resolve) => {
      const docker = spawn('docker', [
        'run',
        '--rm',
        '-v', `${credentialsPath}:/home/agent/.claude/.credentials.json:ro`,
        'otto-agent-runner:latest',
        'claude', '-p', testPrompt
      ], {
        shell: true,
        timeout: 60000
      });

      let stdout = '';
      let stderr = '';

      docker.stdout?.on('data', (data) => { stdout += data.toString(); });
      docker.stderr?.on('data', (data) => { stderr += data.toString(); });

      docker.on('error', (err) => {
        // Docker not available, fall back to direct test
        resolve({ success: false, error: `Docker not available: ${err.message}` });
      });

      docker.on('close', (code) => {
        if (code === 0 && stdout.trim()) {
          resolve({
            success: true,
            message: stdout.trim()
          });
        } else if (code === 0) {
          resolve({
            success: true,
            message: `Welcome ${userName}! Your Claude credentials are working correctly.`
          });
        } else {
          resolve({
            success: false,
            error: stderr || 'Claude CLI test failed - credentials may be invalid or expired'
          });
        }
      });
    });

    // If Docker failed, try direct CLI as fallback (for dev environments with claude installed)
    if (!dockerResult.success && dockerResult.error?.includes('Docker not available')) {
      return runDirectCliTest(credentialsPath, userName);
    }

    return dockerResult;
  } finally {
    // Cleanup temp directory
    try {
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Run credential test using direct CLI (fallback for dev environments)
 */
async function runDirectCliTest(
  credentialsPath: string,
  userName: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  return new Promise((resolve) => {
    // Set HOME to temp directory so claude uses our credentials
    const testEnv = {
      ...process.env,
      CLAUDE_CONFIG_DIR: join(credentialsPath, '..'),
    };

    // Simple test prompt
    const testPrompt = `Say: "Connection successful! Hi ${userName}, your Claude credentials are working."`;

    const claude = spawn('claude', ['-p', testPrompt], {
      shell: true,
      timeout: 60000,
      env: testEnv
    });

    let stdout = '';
    let stderr = '';

    claude.stdout?.on('data', (data) => { stdout += data.toString(); });
    claude.stderr?.on('data', (data) => { stderr += data.toString(); });

    claude.on('error', (err) => {
      resolve({
        success: false,
        error: `Claude CLI not available: ${err.message}. Install with: npm install -g @anthropic-ai/claude-code`
      });
    });

    claude.on('close', (code) => {
      if (code === 0 && stdout.trim()) {
        resolve({
          success: true,
          message: stdout.trim()
        });
      } else if (code === 0) {
        resolve({
          success: true,
          message: `Welcome ${userName}! Your Claude credentials are working correctly.`
        });
      } else {
        resolve({
          success: false,
          error: stderr || stdout || 'Claude CLI test failed - credentials may be invalid or expired'
        });
      }
    });
  });
}

/**
 * Run credential test using Kubernetes pod
 * Used in production environment
 */
async function runK8sCredentialTest(
  orgId: string,
  credentials: Record<string, unknown>,
  userName: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  // Import K8s functions dynamically to avoid circular dependencies
  const {
    ensureOrgNamespace,
    ensureClaudeCredentialsSecret,
    getCoreApi,
    getPodStatus,
    getPodLogs,
    deletePod
  } = await import('../services/k8sService.js');
  const { config } = await import('../config/index.js');

  const namespace = await ensureOrgNamespace(orgId);
  const testPodName = `claude-test-${Date.now()}`;

  // Simple test prompt
  const testPrompt = `Say: "Connection successful! Hi ${userName}, your Claude credentials are working."`;

  try {
    // Ensure credentials secret exists
    await ensureClaudeCredentialsSecret(namespace, JSON.stringify(credentials));

    // Create a test pod that runs claude with a test prompt
    const api = getCoreApi();

    const podSpec = {
      metadata: {
        name: testPodName,
        namespace,
        labels: {
          'ottoagent.dev/component': 'credential-test',
          'ottoagent.dev/org-id': orgId,
        },
      },
      spec: {
        restartPolicy: 'Never' as const,
        terminationGracePeriodSeconds: 10,
        containers: [
          {
            name: 'test',
            image: config.k8s.agentImage,
            imagePullPolicy: config.isDevelopment ? 'Never' as const : 'IfNotPresent' as const,
            command: ['claude', '-p', testPrompt],
            volumeMounts: [
              {
                name: 'claude-credentials',
                mountPath: '/home/agent/.claude/.credentials.json',
                subPath: '.credentials.json',
                readOnly: true,
              },
            ],
          },
        ],
        volumes: [
          {
            name: 'claude-credentials',
            secret: {
              secretName: 'claude-credentials',
            },
          },
        ],
        securityContext: {
          runAsNonRoot: true,
          runAsUser: 1001,
          runAsGroup: 1001,
        },
      },
    };

    await api.createNamespacedPod({
      namespace,
      body: podSpec,
    });

    // Wait for pod to complete (max 90 seconds for AI response)
    const startTime = Date.now();
    const timeout = 90000;

    while (Date.now() - startTime < timeout) {
      const status = await getPodStatus(testPodName, namespace);

      if (!status) {
        return { success: false, error: 'Test pod disappeared unexpectedly' };
      }

      if (status.status === 'succeeded') {
        // Get logs to get the welcome message
        const logStream = await getPodLogs(testPodName, namespace, { container: 'test' });
        let logs = '';
        if (logStream) {
          for await (const chunk of logStream) {
            logs += chunk;
          }
        }
        return {
          success: true,
          message: logs.trim() || `Welcome ${userName}! Your Claude credentials are working correctly.`
        };
      }

      if (status.status === 'failed') {
        // Get logs to see what went wrong
        const logStream = await getPodLogs(testPodName, namespace, { container: 'test' });
        let logs = '';
        if (logStream) {
          for await (const chunk of logStream) {
            logs += chunk;
          }
        }
        return {
          success: false,
          error: logs.trim() || 'Claude CLI test failed - credentials may be invalid or expired'
        };
      }

      // Wait before checking again
      await new Promise(r => setTimeout(r, 2000));
    }

    return { success: false, error: 'Test timed out waiting for pod to complete' };

  } finally {
    // Cleanup test pod
    try {
      await deletePod(testPodName, namespace);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * POST /api/claude-auth/sync
 * Sync credentials from desktop client
 * Same as upload but with better naming for automated sync
 */
router.post('/sync', requireAuth, (req: Request, res: Response): void => {
  void handleSync(req, res);
});

async function handleSync(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    // Get org context from header (desktop client sends internal org ID)
    // Fall back to Clerk org ID if header not provided
    const headerOrgId = req.headers['x-org-id'];
    const clerkOrgId = auth.orgId;
    const orgIdStr = (typeof headerOrgId === 'string' ? headerOrgId : null) ?? clerkOrgId;

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization specified' });
      return;
    }

    // Try to find org by internal ID first (from desktop client), then by Clerk ID
    let org = await getOrgById(orgIdStr);
    if (!org) {
      // Fallback: try Clerk ID lookup (for web UI requests)
      org = await getOrgByClerkId(orgIdStr);
    }
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this organization' });
      return;
    }

    // Validate credentials structure
    const { credentials } = req.body;
    if (!credentials || typeof credentials !== 'object') {
      res.status(400).json({ error: 'Missing credentials in request body' });
      return;
    }

    if (!credentials.claudeAiOauth?.accessToken) {
      res.status(400).json({ error: 'Invalid credentials format. Missing OAuth access token.' });
      return;
    }

    // Store the credentials
    await storeClaudeCredentials(org.id, user.id, credentials);

    console.log(`[ClaudeAuth] Credentials synced for org ${org.id} by user ${user.id} via desktop client`);

    // Auto-resume any paused projects for this org
    const resumedCount = await resumePausedProjectsForOrg(org.id);
    if (resumedCount > 0) {
      console.log(`[ClaudeAuth] Auto-resumed ${resumedCount} paused project(s) for org ${org.id}`);
    }

    res.json({
      success: true,
      resumedProjects: resumedCount,
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[ClaudeAuth] Error syncing credentials:', error);
    res.status(500).json({
      error: 'Failed to sync credentials',
    });
  }
}

/**
 * POST /api/claude-auth/oauth-token
 * Store OAuth token from `claude setup-token`
 * This is simpler than full credentials - just paste the token
 */
router.post('/oauth-token', requireAuth, (req: Request, res: Response): void => {
  void handleOAuthToken(req, res);
});

async function handleOAuthToken(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({ error: 'Not a member of this organization' });
      return;
    }

    // Validate token
    const { token } = req.body;
    if (!token || typeof token !== 'string' || token.trim().length < 10) {
      res.status(400).json({ error: 'Invalid token. Please provide the OAuth token from `claude setup-token`.' });
      return;
    }

    // Store the OAuth token
    await storeOAuthToken(org.id, user.id, token.trim());

    console.log(`[ClaudeAuth] OAuth token stored for org ${org.id} by user ${user.id}`);

    // Auto-resume any paused projects for this org
    const resumedCount = await resumePausedProjectsForOrg(org.id);
    if (resumedCount > 0) {
      console.log(`[ClaudeAuth] Auto-resumed ${resumedCount} paused project(s) for org ${org.id}`);
    }

    res.json({ success: true, resumedProjects: resumedCount });
  } catch (error) {
    console.error('[ClaudeAuth] Error storing OAuth token:', error);
    res.status(500).json({
      error: 'Failed to store OAuth token',
    });
  }
}

/**
 * GET /api/claude-auth/oauth-token/status
 * Check if OAuth token is configured
 */
router.get('/oauth-token/status', requireAuth, (req: Request, res: Response): void => {
  void handleOAuthTokenStatus(req, res);
});

async function handleOAuthTokenStatus(req: Request, res: Response): Promise<void> {
  try {
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }

    // Get org context
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({ error: 'No organization selected' });
      return;
    }

    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    const hasToken = await hasOAuthToken(org.id);

    res.json({ configured: hasToken });
  } catch (error) {
    console.error('[ClaudeAuth] Error checking OAuth token status:', error);
    res.status(500).json({
      error: 'Failed to check OAuth token status',
    });
  }
}

export { router as claudeAuthRouter };
