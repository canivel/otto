/**
 * GitHub routes
 * Handles GitHub App integration API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  getGitHubAppConfig,
  getInstallUrl,
  storeInstallation,
  getInstallationByOrgId,
  listInstallationRepos,
} from '../services/githubService.js';

const router = Router();

/**
 * GET /api/github/install-url
 * Returns the GitHub App installation URL
 * Requires org context to associate installation with org
 */
function getInstallUrlHandler(req: Request, res: Response): void {
  try {
    const config = getGitHubAppConfig();
    if (!config) {
      res.status(503).json({
        error: 'GitHubNotConfigured',
        message: 'GitHub App integration is not configured',
      });
      return;
    }

    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    // Build installation URL with state parameter for org association
    // The state parameter will help us associate the installation with the org
    // Format: base64-encoded JSON with orgId
    const state = Buffer.from(JSON.stringify({ orgId: org.id })).toString('base64url');

    // For GitHub Apps, the installation URL can include a state parameter
    // that GitHub will return in the callback
    const installUrl = `${getInstallUrl()}?state=${state}`;

    res.status(200).json({
      installUrl,
      message: 'Use this URL to install the GitHub App and grant repository access',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get install URL';
    res.status(500).json({
      error: 'InstallUrlFailed',
      message,
    });
  }
}

/**
 * GET /api/github/callback
 * Handles OAuth callback from GitHub App installation
 * Query params: installation_id, setup_action, state
 */
async function callbackHandler(req: Request, res: Response): Promise<void> {
  try {
    const { installation_id, setup_action, state } = req.query as {
      installation_id?: string;
      setup_action?: string;
      state?: string;
    };

    // Validate installation_id
    if (!installation_id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Missing installation_id parameter',
      });
      return;
    }

    const installationId = parseInt(installation_id, 10);
    if (isNaN(installationId)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Invalid installation_id parameter',
      });
      return;
    }

    // Decode state to get orgId
    let orgId: string | null = null;
    if (state) {
      try {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as { orgId?: string };
        orgId = decoded.orgId ?? null;
      } catch {
        // Invalid state, we'll require org context from session
      }
    }

    // If no orgId from state, require org context
    if (!orgId) {
      const orgReq = req as OrgContextRequest;
      if (!orgReq.org) {
        res.status(400).json({
          error: 'MissingOrgContext',
          message: 'Unable to determine organization. Please provide state parameter or org context.',
        });
        return;
      }
      orgId = orgReq.org.id;
    }

    // Handle different setup actions
    if (setup_action === 'install' || setup_action === 'update') {
      // Get installation details from GitHub
      const config = getGitHubAppConfig();
      if (!config) {
        res.status(503).json({
          error: 'GitHubNotConfigured',
          message: 'GitHub App integration is not configured',
        });
        return;
      }

      // For now, we'll store basic installation data
      // In a real implementation, you'd call the GitHub API to get full details
      const installation = await storeInstallation(orgId, {
        installationId,
        accountLogin: 'unknown', // Would be fetched from GitHub API
        accountType: 'Organization', // Would be fetched from GitHub API
      });

      res.status(200).json({
        success: true,
        installation: {
          id: installation.id,
          installationId: installation.installationId,
          accountLogin: installation.accountLogin,
          accountType: installation.accountType,
          createdAt: installation.createdAt,
        },
        message: setup_action === 'install' ? 'GitHub App installed successfully' : 'GitHub App installation updated',
      });
    } else if (setup_action === 'request') {
      // User requested installation but doesn't have permission
      res.status(200).json({
        success: false,
        message: 'Installation request sent. An administrator needs to approve the installation.',
      });
    } else {
      res.status(400).json({
        error: 'InvalidAction',
        message: `Unknown setup action: ${setup_action}`,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to process callback';
    res.status(500).json({
      error: 'CallbackFailed',
      message,
    });
  }
}

/**
 * GET /api/github/repos
 * Lists repositories accessible to the org's GitHub installation
 */
async function listReposHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    // Get the org's GitHub installation
    const installation = await getInstallationByOrgId(org.id);
    if (!installation) {
      res.status(403).json({
        error: 'NoInstallation',
        message: 'No GitHub App installation found for this organization. Please install the GitHub App first.',
      });
      return;
    }

    // List repositories
    const repos = await listInstallationRepos(installation.installationId);

    res.status(200).json({
      repos: repos.map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.fullName,
        private: repo.private,
        description: repo.description,
        htmlUrl: repo.htmlUrl,
        cloneUrl: repo.cloneUrl,
        defaultBranch: repo.defaultBranch,
        owner: {
          login: repo.owner.login,
          avatarUrl: repo.owner.avatarUrl,
        },
      })),
      total: repos.length,
      installation: {
        id: installation.id,
        accountLogin: installation.accountLogin,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list repositories';

    // Check for specific GitHub API errors
    if (message.includes('Bad credentials') || message.includes('Not Found')) {
      res.status(403).json({
        error: 'AccessDenied',
        message: 'Unable to access GitHub repositories. The installation may have been revoked.',
      });
      return;
    }

    res.status(500).json({
      error: 'ListReposFailed',
      message,
    });
  }
}

/**
 * GET /api/github/installation
 * Gets the current org's GitHub installation status
 */
async function getInstallationHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    const installation = await getInstallationByOrgId(org.id);

    if (!installation) {
      res.status(200).json({
        installed: false,
        message: 'No GitHub App installation found for this organization',
      });
      return;
    }

    res.status(200).json({
      installed: true,
      installation: {
        id: installation.id,
        installationId: installation.installationId,
        accountLogin: installation.accountLogin,
        accountType: installation.accountType,
        createdAt: installation.createdAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get installation status';
    res.status(500).json({
      error: 'GetInstallationFailed',
      message,
    });
  }
}

// Wire up routes
// Install URL requires org context to associate installation
router.get('/install-url', requireOrgContext, (req: Request, res: Response): void => {
  getInstallUrlHandler(req, res);
});

// Callback may or may not have org context (depends on state parameter)
router.get('/callback', (req: Request, res: Response): void => {
  void callbackHandler(req, res);
});

// Repos and installation status require org context
router.get('/repos', requireOrgContext, (req: Request, res: Response): void => {
  void listReposHandler(req, res);
});

router.get('/installation', requireOrgContext, (req: Request, res: Response): void => {
  void getInstallationHandler(req, res);
});

export { router as githubRouter };
