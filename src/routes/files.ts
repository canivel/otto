/**
 * Files routes
 * Handles file browsing API endpoints for project artifacts
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectFileTree, getProjectFileContent } from '../services/fileService.js';

const router = Router({ mergeParams: true });

/**
 * GET /api/projects/:projectId/files
 * Get file tree for a project
 * Query params: path (optional, defaults to root)
 */
async function getFileTreeHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId } = req.params;
    const path = (req.query['path'] as string) || '';

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const files = await getProjectFileTree(projectId, org.id, path);

    res.status(200).json({
      path: path || '/',
      files,
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    if (err.code === 'NO_GITHUB') {
      res.status(400).json({
        error: 'NoGitHub',
        message: err.message,
      });
      return;
    }

    if (err.code === 'INVALID_URL') {
      res.status(400).json({
        error: 'InvalidUrl',
        message: err.message,
      });
      return;
    }

    // Handle GitHub API errors
    if ('status' in err && typeof (err as { status?: number }).status === 'number') {
      const status = (err as { status: number }).status;
      if (status === 404) {
        res.status(404).json({
          error: 'PathNotFound',
          message: 'The specified path was not found in the repository',
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to get file tree';
    res.status(500).json({
      error: 'GetFilesFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/files/content
 * Get content of a specific file
 * Query params: path (required)
 */
async function getFileContentHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { projectId } = req.params;
    const path = req.query['path'] as string;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!path) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'File path is required',
      });
      return;
    }

    const file = await getProjectFileContent(projectId, org.id, path);

    res.status(200).json({
      file,
    });
  } catch (error) {
    const err = error as Error & { code?: string };

    if (err.code === 'NOT_FOUND') {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    if (err.code === 'NO_GITHUB') {
      res.status(400).json({
        error: 'NoGitHub',
        message: err.message,
      });
      return;
    }

    if (err.code === 'INVALID_URL') {
      res.status(400).json({
        error: 'InvalidUrl',
        message: err.message,
      });
      return;
    }

    if (err.code === 'IS_DIRECTORY') {
      res.status(400).json({
        error: 'IsDirectory',
        message: err.message,
      });
      return;
    }

    // Handle GitHub API errors
    if ('status' in err && typeof (err as { status?: number }).status === 'number') {
      const status = (err as { status: number }).status;
      if (status === 404) {
        res.status(404).json({
          error: 'FileNotFound',
          message: 'The specified file was not found in the repository',
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to get file content';
    res.status(500).json({
      error: 'GetContentFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void getFileTreeHandler(req, res);
});

router.get('/content', requireOrgContext, (req: Request, res: Response): void => {
  void getFileContentHandler(req, res);
});

export { router as filesRouter };
